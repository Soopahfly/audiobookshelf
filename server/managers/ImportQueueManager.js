const Path = require('path')
const fs = require('../libs/fsExtra')
const Logger = require('../Logger')
const Database = require('../Database')
const LibraryScanner = require('../scanner/LibraryScanner')
const { filePathToPOSIX } = require('../utils/fileUtils')

class ImportQueueManager {
  constructor() {}

  /**
   * Add detected files to the import queue
   * @param {Object[]} fileUpdates - Array of file update objects from watcher
   * @param {Object} task - Pending task object
   * @returns {Promise<void>}
   */
  async addToQueue(fileUpdates, task) {
    if (!fileUpdates || !fileUpdates.length) {
      return
    }

    // Group files by their parent directory (likely the audiobook folder)
    const groupedByPath = {}
    for (const update of fileUpdates) {
      const parentDir = Path.dirname(update.path)
      if (!groupedByPath[parentDir]) {
        groupedByPath[parentDir] = []
      }
      groupedByPath[parentDir].push(update)
    }

    // Create queue items for each detected folder
    for (const [path, files] of Object.entries(groupedByPath)) {
      try {
        const firstFile = files[0]
        const metadata = await this.extractMetadata(path)
        const stats = await this.getPathStats(files)

        await Database.importQueueItemModel.create({
          libraryId: firstFile.libraryId,
          folderId: firstFile.folderId,
          path: filePathToPOSIX(path),
          detectedAt: new Date(),
          status: 'pending',
          metadata: metadata,
          fileCount: stats.fileCount,
          totalSize: stats.totalSize
        })

        Logger.info(`[ImportQueueManager] Added to queue: ${path}`)
      } catch (error) {
        Logger.error(`[ImportQueueManager] Failed to add to queue: ${path}`, error)
      }
    }

    if (task) {
      task.setFinished('Items added to import queue')
      const TaskManager = require('./TaskManager')
      TaskManager.taskFinished(task)
    }
  }

  /**
   * Extract metadata from folder/file path
   * @param {string} path - Path to audiobook folder
   * @returns {Promise<Object>} Extracted metadata
   */
  async extractMetadata(path) {
    const pathParts = path.split(Path.sep).filter((p) => p)
    const metadata = {
      title: '',
      author: '',
      series: '',
      narrator: ''
    }

    // Get the last part (likely the book title or folder name)
    const lastPart = pathParts[pathParts.length - 1]

    // Pattern 1: "Author Name - Book Title"
    if (lastPart.includes(' - ')) {
      const parts = lastPart.split(' - ')
      metadata.author = parts[0].trim()
      metadata.title = parts[1].trim()
    }
    // Pattern 2: "Book Title (Author Name)"
    else if (lastPart.includes('(') && lastPart.includes(')')) {
      const match = lastPart.match(/^(.+?)\s*\((.+?)\)/)
      if (match) {
        metadata.title = match[1].trim()
        metadata.author = match[2].trim()
      } else {
        metadata.title = lastPart
      }
    }
    // Pattern 3: Just use the folder name as title
    else {
      metadata.title = lastPart
    }

    // Check parent directories for author/series
    if (pathParts.length >= 2 && !metadata.author) {
      const parentPart = pathParts[pathParts.length - 2]
      // If parent looks like an author name (doesn't have special characters)
      if (!parentPart.includes('-') && !parentPart.includes('(')) {
        metadata.author = parentPart
      }
    }

    if (pathParts.length >= 3 && !metadata.series) {
      const grandparentPart = pathParts[pathParts.length - 3]
      // Check if it might be a series
      if (grandparentPart.toLowerCase().includes('series') || grandparentPart.match(/\d+/)) {
        metadata.series = grandparentPart
      }
    }

    return metadata
  }

  /**
   * Get file count and total size for a set of files
   * @param {Object[]} files - Array of file objects
   * @returns {Promise<Object>} Stats object with fileCount and totalSize
   */
  async getPathStats(files) {
    let totalSize = 0
    let fileCount = 0

    for (const file of files) {
      try {
        const stat = await fs.stat(file.path)
        if (stat.isFile()) {
          totalSize += stat.size
          fileCount++
        }
      } catch (error) {
        Logger.warn(`[ImportQueueManager] Failed to stat file: ${file.path}`)
      }
    }

    return { fileCount, totalSize }
  }

  /**
   * Approve an import queue item and import it
   * @param {string} itemId - Import queue item ID
   * @returns {Promise<Object>} Result object
   */
  async approveItem(itemId) {
    try {
      const item = await Database.importQueueItemModel.findByPk(itemId, {
        include: [
          {
            model: Database.libraryModel
          },
          {
            model: Database.libraryFolderModel
          }
        ]
      })

      if (!item) {
        return { success: false, error: 'Import queue item not found' }
      }

      if (item.status !== 'pending') {
        return { success: false, error: 'Item is not pending' }
      }

      // Get library and folder
      const library = item.library
      const folder = item.libraryFolder

      if (!library || !folder) {
        return { success: false, error: 'Library or folder not found' }
      }

      // Determine output directory based on metadata
      const { title, author, series } = item.metadata || {}
      let outputDirectory = folder.path

      if (library.mediaType === 'book') {
        if (author) {
          outputDirectory = Path.join(outputDirectory, author)
          if (series) {
            outputDirectory = Path.join(outputDirectory, series)
          }
        }
        if (title) {
          outputDirectory = Path.join(outputDirectory, title)
        }
      } else {
        // Podcast
        if (title) {
          outputDirectory = Path.join(outputDirectory, title)
        }
      }

      // Ensure output directory exists
      await fs.ensureDir(outputDirectory)

      // Copy or move files to library folder
      const sourcePath = item.path
      const destPath = outputDirectory

      // Check if source and dest are the same
      if (filePathToPOSIX(sourcePath) === filePathToPOSIX(destPath)) {
        Logger.info(`[ImportQueueManager] Source and destination are the same, triggering scan: ${sourcePath}`)
      } else {
        // Copy the entire directory
        Logger.info(`[ImportQueueManager] Copying ${sourcePath} to ${destPath}`)
        await fs.copy(sourcePath, destPath)
      }

      // Mark as approved
      await item.approve()

      // Trigger library scan for this folder
      Logger.info(`[ImportQueueManager] Triggering scan for ${destPath}`)
      LibraryScanner.scanLibraryItemByPath(library.id, destPath)

      return { success: true }
    } catch (error) {
      Logger.error(`[ImportQueueManager] Failed to approve item ${itemId}:`, error)
      return { success: false, error: error.message }
    }
  }

  /**
   * Reject an import queue item
   * @param {string} itemId - Import queue item ID
   * @param {boolean} deleteFiles - Whether to delete the source files
   * @returns {Promise<Object>} Result object
   */
  async rejectItem(itemId, deleteFiles = false) {
    try {
      const item = await Database.importQueueItemModel.findByPk(itemId, {
        include: [
          {
            model: Database.libraryModel
          }
        ]
      })

      if (!item) {
        return { success: false, error: 'Import queue item not found' }
      }

      if (item.status !== 'pending') {
        return { success: false, error: 'Item is not pending' }
      }

      // Check library settings for deleteRejectedImports
      const library = item.library
      const shouldDelete = deleteFiles || library?.settings?.deleteRejectedImports === true

      if (shouldDelete) {
        try {
          Logger.info(`[ImportQueueManager] Deleting rejected files: ${item.path}`)
          await fs.remove(item.path)
        } catch (error) {
          Logger.error(`[ImportQueueManager] Failed to delete files at ${item.path}:`, error)
          // Continue even if deletion fails
        }
      }

      // Mark as rejected
      await item.reject()

      return { success: true }
    } catch (error) {
      Logger.error(`[ImportQueueManager] Failed to reject item ${itemId}:`, error)
      return { success: false, error: error.message }
    }
  }

  /**
   * Get statistics about the import queue
   * @param {string} [libraryId] - Optional library ID to filter by
   * @returns {Promise<Object>} Queue statistics
   */
  async getQueueStats(libraryId = null) {
    try {
      const where = { status: 'pending' }
      if (libraryId) {
        where.libraryId = libraryId
      }

      const count = await Database.importQueueItemModel.count({ where })
      return { pendingCount: count }
    } catch (error) {
      Logger.error('[ImportQueueManager] Failed to get queue stats:', error)
      return { pendingCount: 0 }
    }
  }
}

module.exports = new ImportQueueManager()
