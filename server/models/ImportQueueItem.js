const { DataTypes, Model } = require('sequelize')

/**
 * @typedef ImportQueueMetadata
 * @property {string} title
 * @property {string} author
 * @property {string} series
 * @property {string} narrator
 */

class ImportQueueItem extends Model {
  constructor(values, options) {
    super(values, options)

    /** @type {UUIDV4} */
    this.id
    /** @type {UUIDV4} */
    this.libraryId
    /** @type {UUIDV4} */
    this.folderId
    /** @type {string} */
    this.path
    /** @type {Date} */
    this.detectedAt
    /** @type {string} */
    this.status
    /** @type {ImportQueueMetadata} */
    this.metadata
    /** @type {number} */
    this.fileCount
    /** @type {number} */
    this.totalSize
    /** @type {Date} */
    this.createdAt
    /** @type {Date} */
    this.updatedAt
  }

  /**
   * Get all pending import queue items
   * @param {string} [libraryId] - Optional library ID to filter by
   * @returns {Promise<ImportQueueItem[]>}
   */
  static findPending(libraryId = null) {
    const where = { status: 'pending' }
    if (libraryId) {
      where.libraryId = libraryId
    }
    return this.findAll({
      where,
      order: [['detectedAt', 'DESC']],
      include: [
        {
          model: this.sequelize.models.library,
          attributes: ['id', 'name', 'mediaType']
        },
        {
          model: this.sequelize.models.libraryFolder,
          attributes: ['id', 'path']
        }
      ]
    })
  }

  /**
   * Get all items for a specific library
   * @param {string} libraryId
   * @returns {Promise<ImportQueueItem[]>}
   */
  static findByLibrary(libraryId) {
    return this.findAll({
      where: { libraryId },
      order: [['detectedAt', 'DESC']],
      include: [
        {
          model: this.sequelize.models.libraryFolder,
          attributes: ['id', 'path']
        }
      ]
    })
  }

  /**
   * Get count of pending items by library
   * @returns {Promise<Object>} Object with libraryId as key and count as value
   */
  static async getPendingCountsByLibrary() {
    const results = await this.findAll({
      attributes: ['libraryId', [this.sequelize.fn('COUNT', this.sequelize.col('id')), 'count']],
      where: { status: 'pending' },
      group: ['libraryId'],
      raw: true
    })
    return results.reduce((acc, result) => {
      acc[result.libraryId] = parseInt(result.count)
      return acc
    }, {})
  }

  /**
   * Initialize model
   * @param {import('../Database').sequelize} sequelize
   */
  static init(sequelize) {
    super.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true
        },
        libraryId: {
          type: DataTypes.UUID,
          allowNull: false
        },
        folderId: {
          type: DataTypes.UUID,
          allowNull: false
        },
        path: {
          type: DataTypes.STRING,
          allowNull: false
        },
        detectedAt: {
          type: DataTypes.DATE,
          allowNull: false
        },
        status: {
          type: DataTypes.ENUM('pending', 'approved', 'rejected'),
          defaultValue: 'pending',
          allowNull: false
        },
        metadata: {
          type: DataTypes.JSON,
          allowNull: true
        },
        fileCount: {
          type: DataTypes.INTEGER,
          defaultValue: 0
        },
        totalSize: {
          type: DataTypes.BIGINT,
          defaultValue: 0
        }
      },
      {
        sequelize,
        modelName: 'importQueueItem'
      }
    )

    const { library, libraryFolder } = sequelize.models
    library.hasMany(ImportQueueItem, {
      foreignKey: 'libraryId',
      onDelete: 'CASCADE'
    })
    ImportQueueItem.belongsTo(library, {
      foreignKey: 'libraryId'
    })

    libraryFolder.hasMany(ImportQueueItem, {
      foreignKey: 'folderId',
      onDelete: 'CASCADE'
    })
    ImportQueueItem.belongsTo(libraryFolder, {
      foreignKey: 'folderId'
    })
  }

  /**
   * Approve this import queue item
   * @returns {Promise<void>}
   */
  async approve() {
    this.status = 'approved'
    await this.save()
  }

  /**
   * Reject this import queue item
   * @returns {Promise<void>}
   */
  async reject() {
    this.status = 'rejected'
    await this.save()
  }

  /**
   * Update metadata for this import queue item
   * @param {ImportQueueMetadata} newMetadata
   * @returns {Promise<void>}
   */
  async updateMetadata(newMetadata) {
    this.metadata = { ...this.metadata, ...newMetadata }
    await this.save()
  }

  /**
   * Convert to JSON for API responses
   * @returns {Object}
   */
  toJSON() {
    const json = {
      id: this.id,
      libraryId: this.libraryId,
      folderId: this.folderId,
      path: this.path,
      detectedAt: this.detectedAt?.valueOf() || null,
      status: this.status,
      metadata: this.metadata || {},
      fileCount: this.fileCount,
      totalSize: this.totalSize,
      createdAt: this.createdAt?.valueOf() || null,
      updatedAt: this.updatedAt?.valueOf() || null
    }

    // Include associated models if loaded
    if (this.library) {
      json.library = {
        id: this.library.id,
        name: this.library.name,
        mediaType: this.library.mediaType
      }
    }

    if (this.libraryFolder) {
      json.folder = {
        id: this.libraryFolder.id,
        path: this.libraryFolder.path
      }
    }

    return json
  }
}

module.exports = ImportQueueItem
