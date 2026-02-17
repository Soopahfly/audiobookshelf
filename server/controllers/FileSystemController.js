const { Request, Response } = require('express')
const Path = require('path')
const Logger = require('../Logger')
const fs = require('../libs/fsExtra')
const { toNumber } = require('../utils/index')
const fileUtils = require('../utils/fileUtils')
const { sanitizeFilename } = require('../utils/fileUtils')
const Database = require('../Database')

/**
 * @typedef RequestUserObject
 * @property {import('../models/User')} user
 *
 * @typedef {Request & RequestUserObject} RequestWithUser
 */

class FileSystemController {
  constructor() {}

  /**
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async getPaths(req, res) {
    if (!req.user.isAdminOrUp) {
      Logger.error(`[FileSystemController] Non-admin user "${req.user.username}" attempting to get filesystem paths`)
      return res.sendStatus(403)
    }

    const relpath = req.query.path
    const level = toNumber(req.query.level, 0)

    // Validate path. Must be absolute
    if (relpath && (!Path.isAbsolute(relpath) || !(await fs.pathExists(relpath)))) {
      Logger.error(`[FileSystemController] Invalid path in query string "${relpath}"`)
      return res.status(400).send('Invalid "path" query string')
    }
    Logger.debug(`[FileSystemController] Getting file paths at ${relpath || 'root'} (${level})`)

    let directories = []

    // Windows returns drives first
    if (global.isWin) {
      if (relpath) {
        directories = await fileUtils.getDirectoriesInPath(relpath, level)
      } else {
        const drives = await fileUtils.getWindowsDrives().catch((error) => {
          Logger.error(`[FileSystemController] Failed to get windows drives`, error)
          return []
        })
        if (drives.length) {
          directories = drives.map((d) => {
            return {
              path: d,
              dirname: d,
              level: 0
            }
          })
        }
      }
    } else {
      directories = await fileUtils.getDirectoriesInPath(relpath || '/', level)
    }

    // Exclude some dirs from this project to be cleaner in Docker
    const excludedDirs = ['node_modules', 'client', 'server', '.git', 'static', 'build', 'dist', 'metadata', 'config', 'sys', 'proc', '.devcontainer', '.nyc_output', '.github', '.vscode'].map((dirname) => {
      return fileUtils.filePathToPOSIX(Path.join(global.appRoot, dirname))
    })
    directories = directories.filter((dir) => {
      return !excludedDirs.includes(dir.path)
    })

    res.json({
      posix: !global.isWin,
      directories
    })
  }

  /**
   * POST: /api/filesystem/pathexists
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async checkPathExists(req, res) {
    if (!req.user.canUpload) {
      Logger.error(`[FileSystemController] User "${req.user.username}" without upload permissions attempting to check path exists`)
      return res.sendStatus(403)
    }

    const { directory, folderPath } = req.body
    if (!directory?.length || typeof directory !== 'string' || !folderPath?.length || typeof folderPath !== 'string') {
      Logger.error(`[FileSystemController] Invalid request body: ${JSON.stringify(req.body)}`)
      return res.status(400).json({
        error: 'Invalid request body'
      })
    }

    // Check that library folder exists
    const libraryFolder = await Database.libraryFolderModel.findOne({
      where: {
        path: folderPath
      }
    })

    if (!libraryFolder) {
      Logger.error(`[FileSystemController] Library folder not found: ${folderPath}`)
      return res.sendStatus(404)
    }

    if (!req.user.checkCanAccessLibrary(libraryFolder.libraryId)) {
      Logger.error(`[FileSystemController] User "${req.user.username}" attempting to check path exists for library "${libraryFolder.libraryId}" without access`)
      return res.sendStatus(403)
    }

    let filepath = Path.join(libraryFolder.path, directory)
    filepath = fileUtils.filePathToPOSIX(filepath)

    // Ensure filepath is inside library folder (prevents directory traversal)
    if (!filepath.startsWith(libraryFolder.path)) {
      Logger.error(`[FileSystemController] Filepath is not inside library folder: ${filepath}`)
      return res.sendStatus(400)
    }

    if (await fs.pathExists(filepath)) {
      return res.json({
        exists: true
      })
    }

    // Check if a library item exists in a subdirectory
    // See: https://github.com/advplyr/audiobookshelf/issues/4146
    const cleanedDirectory = directory.split('/').filter(Boolean).join('/')
    if (cleanedDirectory.includes('/')) {
      // Can only be 2 levels deep
      const possiblePaths = []
      const subdir = Path.dirname(directory)
      possiblePaths.push(fileUtils.filePathToPOSIX(Path.join(folderPath, subdir)))
      if (subdir.includes('/')) {
        possiblePaths.push(fileUtils.filePathToPOSIX(Path.join(folderPath, Path.dirname(subdir))))
      }

      const libraryItem = await Database.libraryItemModel.findOne({
        where: {
          path: possiblePaths
        }
      })

      if (libraryItem) {
        return res.json({
          exists: true,
          libraryItemTitle: libraryItem.title
        })
      }
    }

    return res.json({
      exists: false
    })
  }

  /**
   * Get allowed base paths for browsing
   * Returns library folder paths and their parent directories
   * @returns {Promise<string[]>}
   */
  async getAllowedBasePaths() {
    const libraries = await Database.libraryModel.findAll({
      include: {
        model: Database.libraryFolderModel
      }
    })

    const allowedPaths = new Set()

    for (const library of libraries) {
      for (const folder of library.libraryFolders) {
        // Add the folder path itself
        allowedPaths.add(fileUtils.filePathToPOSIX(Path.normalize(folder.path)))

        // Add parent directories up to root
        let currentPath = folder.path
        for (let i = 0; i < 5; i++) {
          // Limit to 5 levels up
          const parentPath = Path.dirname(currentPath)
          if (parentPath === currentPath) break // Reached root
          allowedPaths.add(fileUtils.filePathToPOSIX(Path.normalize(parentPath)))
          currentPath = parentPath
        }
      }
    }

    return Array.from(allowedPaths)
  }

  /**
   * Check if a path is allowed to be browsed
   * @param {string} requestedPath
   * @param {string[]} allowedPaths
   * @returns {boolean}
   */
  isPathAllowed(requestedPath, allowedPaths) {
    const normalizedPath = fileUtils.filePathToPOSIX(Path.normalize(requestedPath))

    // Check if the path is within any allowed base path
    for (const allowedPath of allowedPaths) {
      if (normalizedPath === allowedPath || normalizedPath.startsWith(allowedPath + '/')) {
        return true
      }
    }

    return false
  }

  /**
   * GET: /api/filesystem/browse
   * Browse directories on the host system
   * Query params: path (optional, defaults to first library folder)
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async browse(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[FileSystemController] User "${req.user.username}" attempted to browse filesystem without upload permission`)
      return res.sendStatus(403)
    }

    const allowedPaths = await this.getAllowedBasePaths()
    let requestedPath = req.query.path

    // If no path specified, use the first allowed path
    if (!requestedPath) {
      if (allowedPaths.length === 0) {
        return res.status(400).send('No library folders configured')
      }
      requestedPath = allowedPaths[0]
    }

    // Validate path is allowed
    if (!this.isPathAllowed(requestedPath, allowedPaths)) {
      Logger.warn(`[FileSystemController] User "${req.user.username}" attempted to browse restricted path: ${requestedPath}`)
      return res.status(403).send('Access to this path is not allowed')
    }

    // Check if path exists
    const pathExists = await fs.pathExists(requestedPath)
    if (!pathExists) {
      return res.status(404).send('Path not found')
    }

    // Check if it's a directory
    const stat = await fs.stat(requestedPath)
    if (!stat.isDirectory()) {
      return res.status(400).send('Path is not a directory')
    }

    try {
      const entries = await fs.readdir(requestedPath, { withFileTypes: true })
      const items = []

      for (const entry of entries) {
        const fullPath = Path.join(requestedPath, entry.name)
        let size = 0
        let modified = null

        try {
          const itemStat = await fs.stat(fullPath)
          size = itemStat.size
          modified = itemStat.mtime
        } catch (error) {
          Logger.debug(`[FileSystemController] Could not stat ${fullPath}: ${error.message}`)
        }

        items.push({
          name: entry.name,
          path: fileUtils.filePathToPOSIX(fullPath),
          type: entry.isDirectory() ? 'directory' : 'file',
          size: size,
          modified: modified
        })
      }

      // Sort: directories first, then by name
      items.sort((a, b) => {
        if (a.type === b.type) {
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        }
        return a.type === 'directory' ? -1 : 1
      })

      const parentPath = Path.dirname(requestedPath)
      const canGoUp = this.isPathAllowed(parentPath, allowedPaths) && parentPath !== requestedPath

      res.json({
        currentPath: fileUtils.filePathToPOSIX(requestedPath),
        parentPath: canGoUp ? fileUtils.filePathToPOSIX(parentPath) : null,
        items: items
      })
    } catch (error) {
      Logger.error(`[FileSystemController] Error browsing path ${requestedPath}:`, error)
      return res.status(500).send('Error reading directory')
    }
  }

  /**
   * POST: /api/filesystem/select
   * Select files/folders from host system and copy or move them to library folder
   * Body: { paths: string[], library: string, folder: string, title: string, author?: string, series?: string, moveFiles?: boolean }
   *
   * @param {RequestWithUser} req
   * @param {Response} res
   */
  async selectFiles(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[FileSystemController] User "${req.user.username}" attempted to select files without upload permission`)
      return res.sendStatus(403)
    }

    const { paths, library: libraryId, folder: folderId, title, author, series, moveFiles } = req.body

    // Validate request body
    if (!Array.isArray(paths) || paths.length === 0) {
      return res.status(400).send('Invalid paths array')
    }
    if (!libraryId || !folderId || typeof libraryId !== 'string' || typeof folderId !== 'string') {
      return res.status(400).send('Invalid library or folder')
    }
    if (!title || typeof title !== 'string') {
      return res.status(400).send('Invalid title')
    }

    // Get library and folder
    const library = await Database.libraryModel.findByIdWithFolders(libraryId)
    if (!library) {
      return res.status(404).send('Library not found')
    }

    if (!req.user.checkCanAccessLibrary(library.id)) {
      Logger.error(`[FileSystemController] User "${req.user.username}" attempting to access library "${library.id}" without permission`)
      return res.sendStatus(403)
    }

    const folder = library.libraryFolders.find((fold) => fold.id === folderId)
    if (!folder) {
      return res.status(404).send('Folder not found')
    }

    // Validate all paths are allowed
    const allowedPaths = await this.getAllowedBasePaths()
    for (const path of paths) {
      if (!this.isPathAllowed(path, allowedPaths)) {
        Logger.warn(`[FileSystemController] User "${req.user.username}" attempted to select restricted path: ${path}`)
        return res.status(403).send(`Access to path is not allowed: ${path}`)
      }
    }

    // Create destination directory
    const outputDirectoryParts = library.isPodcast ? [title] : [author, series, title]
    const cleanedOutputDirectoryParts = outputDirectoryParts.filter(Boolean).map((part) => sanitizeFilename(part))
    const outputDirectory = Path.join(...[folder.path, ...cleanedOutputDirectoryParts])

    await fs.ensureDir(outputDirectory)

    const operation = moveFiles ? 'Moving' : 'Copying'
    Logger.info(`[FileSystemController] ${operation} ${paths.length} items to ${outputDirectory}`)

    try {
      const processedFiles = []

      for (const sourcePath of paths) {
        const pathExists = await fs.pathExists(sourcePath)
        if (!pathExists) {
          Logger.warn(`[FileSystemController] Path does not exist: ${sourcePath}`)
          continue
        }

        const stat = await fs.stat(sourcePath)
        const baseName = Path.basename(sourcePath)
        const destPath = Path.join(outputDirectory, baseName)

        if (stat.isDirectory()) {
          // Copy or move entire directory
          if (moveFiles) {
            await fs.move(sourcePath, destPath)
            Logger.info(`[FileSystemController] Moved directory ${sourcePath} to ${destPath}`)
          } else {
            await fs.copy(sourcePath, destPath)
            Logger.info(`[FileSystemController] Copied directory ${sourcePath} to ${destPath}`)
          }
          processedFiles.push(baseName)
        } else {
          // Copy or move single file
          if (moveFiles) {
            await fs.move(sourcePath, destPath)
            Logger.info(`[FileSystemController] Moved file ${sourcePath} to ${destPath}`)
          } else {
            await fs.copy(sourcePath, destPath)
            Logger.info(`[FileSystemController] Copied file ${sourcePath} to ${destPath}`)
          }
          processedFiles.push(baseName)
        }
      }

      res.json({
        success: true,
        outputDirectory: outputDirectory,
        processedFiles: processedFiles,
        operation: moveFiles ? 'moved' : 'copied'
      })
    } catch (error) {
      Logger.error(`[FileSystemController] Error ${moveFiles ? 'moving' : 'copying'} files:`, error)
      return res.status(500).send(`Error ${moveFiles ? 'moving' : 'copying'} files: ` + error.message)
    }
  }
}
module.exports = new FileSystemController()
