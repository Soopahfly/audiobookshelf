const Logger = require('../Logger')
const Database = require('../Database')

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 */

class ImportQueueController {
  constructor() {}

  /**
   * GET: /api/import-queue
   * Get all import queue items, optionally filtered by library
   *
   * @param {Request} req
   * @param {Response} res
   */
  async getAll(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to access import queue without upload permission`)
      return res.sendStatus(403)
    }

    const libraryId = req.query.library

    try {
      const items = await Database.importQueueItemModel.findPending(libraryId)
      res.json({
        items: items.map((item) => item.toJSON())
      })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to get import queue items:', error)
      res.status(500).send('Failed to get import queue items')
    }
  }

  /**
   * GET: /api/import-queue/stats
   * Get statistics about pending imports by library
   *
   * @param {Request} req
   * @param {Response} res
   */
  async getStats(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to access import queue stats without upload permission`)
      return res.sendStatus(403)
    }

    try {
      const counts = await Database.importQueueItemModel.getPendingCountsByLibrary()
      res.json({ pendingByLibrary: counts })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to get import queue stats:', error)
      res.status(500).send('Failed to get import queue stats')
    }
  }

  /**
   * GET: /api/import-queue/:id
   * Get a single import queue item
   *
   * @param {Request} req
   * @param {Response} res
   */
  async getOne(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to access import queue item without upload permission`)
      return res.sendStatus(403)
    }

    const { id } = req.params

    try {
      const item = await Database.importQueueItemModel.findByPk(id, {
        include: [
          {
            model: Database.libraryModel,
            attributes: ['id', 'name', 'mediaType']
          },
          {
            model: Database.libraryFolderModel,
            attributes: ['id', 'path']
          }
        ]
      })

      if (!item) {
        return res.status(404).send('Import queue item not found')
      }

      res.json(item.toJSON())
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to get import queue item:', error)
      res.status(500).send('Failed to get import queue item')
    }
  }

  /**
   * PATCH: /api/import-queue/:id
   * Update metadata for an import queue item
   *
   * @param {Request} req
   * @param {Response} res
   */
  async updateMetadata(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to update import queue item without upload permission`)
      return res.sendStatus(403)
    }

    const { id } = req.params
    const { metadata } = req.body

    if (!metadata) {
      return res.status(400).send('Metadata is required')
    }

    try {
      const item = await Database.importQueueItemModel.findByPk(id)

      if (!item) {
        return res.status(404).send('Import queue item not found')
      }

      await item.updateMetadata(metadata)
      res.json(item.toJSON())
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to update import queue item metadata:', error)
      res.status(500).send('Failed to update metadata')
    }
  }

  /**
   * POST: /api/import-queue/:id/approve
   * Approve and import an item from the queue
   *
   * @param {Request} req
   * @param {Response} res
   */
  async approve(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to approve import without upload permission`)
      return res.sendStatus(403)
    }

    const { id } = req.params

    try {
      const ImportQueueManager = require('../managers/ImportQueueManager')
      const result = await ImportQueueManager.approveItem(id)

      if (!result.success) {
        return res.status(400).send(result.error || 'Failed to approve item')
      }

      res.json({ success: true, message: 'Item approved and imported successfully' })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to approve import queue item:', error)
      res.status(500).send('Failed to approve item')
    }
  }

  /**
   * POST: /api/import-queue/:id/reject
   * Reject and optionally delete an item from the queue
   *
   * @param {Request} req
   * @param {Response} res
   */
  async reject(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to reject import without upload permission`)
      return res.sendStatus(403)
    }

    const { id } = req.params
    const { deleteFiles } = req.body

    try {
      const ImportQueueManager = require('../managers/ImportQueueManager')
      const result = await ImportQueueManager.rejectItem(id, deleteFiles === true)

      if (!result.success) {
        return res.status(400).send(result.error || 'Failed to reject item')
      }

      res.json({ success: true, message: 'Item rejected successfully' })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to reject import queue item:', error)
      res.status(500).send('Failed to reject item')
    }
  }

  /**
   * POST: /api/import-queue/batch-approve
   * Approve multiple items
   *
   * @param {Request} req
   * @param {Response} res
   */
  async batchApprove(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to batch approve without upload permission`)
      return res.sendStatus(403)
    }

    const { ids } = req.body

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).send('Array of IDs is required')
    }

    try {
      const ImportQueueManager = require('../managers/ImportQueueManager')
      const results = await Promise.all(ids.map((id) => ImportQueueManager.approveItem(id)))

      const successful = results.filter((r) => r.success).length
      const failed = results.filter((r) => !r.success).length

      res.json({
        success: true,
        approved: successful,
        failed: failed,
        total: ids.length
      })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to batch approve items:', error)
      res.status(500).send('Failed to batch approve items')
    }
  }

  /**
   * POST: /api/import-queue/batch-reject
   * Reject multiple items
   *
   * @param {Request} req
   * @param {Response} res
   */
  async batchReject(req, res) {
    if (!req.user.canUpload) {
      Logger.warn(`[ImportQueueController] User "${req.user.username}" attempted to batch reject without upload permission`)
      return res.sendStatus(403)
    }

    const { ids, deleteFiles } = req.body

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).send('Array of IDs is required')
    }

    try {
      const ImportQueueManager = require('../managers/ImportQueueManager')
      const results = await Promise.all(ids.map((id) => ImportQueueManager.rejectItem(id, deleteFiles === true)))

      const successful = results.filter((r) => r.success).length
      const failed = results.filter((r) => !r.success).length

      res.json({
        success: true,
        rejected: successful,
        failed: failed,
        total: ids.length
      })
    } catch (error) {
      Logger.error('[ImportQueueController] Failed to batch reject items:', error)
      res.status(500).send('Failed to batch reject items')
    }
  }
}

module.exports = new ImportQueueController()
