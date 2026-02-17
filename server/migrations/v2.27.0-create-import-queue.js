/**
 * @typedef MigrationContext
 * @property {import('sequelize').QueryInterface} queryInterface - a Sequelize QueryInterface object.
 * @property {import('../Logger')} logger - a Logger object.
 *
 * @typedef MigrationOptions
 * @property {MigrationContext} context - an object containing the migration context.
 */

const migrationVersion = '2.27.0'
const migrationName = `${migrationVersion}-create-import-queue`
const loggerPrefix = `[${migrationVersion} migration]`

/**
 * This migration creates the importQueue table for storing pending audiobook imports.
 *
 * @param {MigrationOptions} options - an object containing the migration context.
 * @returns {Promise<void>} - A promise that resolves when the migration is complete.
 */
async function up({ context: { queryInterface, logger } }) {
  logger.info(`${loggerPrefix} UPGRADE BEGIN: ${migrationName}`)

  const DataTypes = queryInterface.sequelize.Sequelize.DataTypes

  if (!(await queryInterface.tableExists('importQueue'))) {
    logger.info(`${loggerPrefix} Creating importQueue table`)
    await queryInterface.createTable('importQueue', {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
      },
      libraryId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'libraries',
          key: 'id'
        },
        onDelete: 'CASCADE'
      },
      folderId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
          model: 'libraryFolders',
          key: 'id'
        },
        onDelete: 'CASCADE'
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
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false
      }
    })

    // Add indices for common queries
    await queryInterface.addIndex('importQueue', ['libraryId', 'status'])
    await queryInterface.addIndex('importQueue', ['status'])
    await queryInterface.addIndex('importQueue', ['detectedAt'])

    logger.info(`${loggerPrefix} Created importQueue table`)
  } else {
    logger.info(`${loggerPrefix} importQueue table already exists`)
  }

  logger.info(`${loggerPrefix} UPGRADE END: ${migrationName}`)
}

/**
 * This migration drops the importQueue table.
 *
 * @param {MigrationOptions} options - an object containing the migration context.
 * @returns {Promise<void>} - A promise that resolves when the migration is complete.
 */
async function down({ context: { queryInterface, logger } }) {
  logger.info(`${loggerPrefix} DOWNGRADE BEGIN: ${migrationName}`)

  if (await queryInterface.tableExists('importQueue')) {
    logger.info(`${loggerPrefix} Dropping importQueue table`)
    await queryInterface.dropTable('importQueue')
    logger.info(`${loggerPrefix} Dropped importQueue table`)
  } else {
    logger.info(`${loggerPrefix} importQueue table does not exist`)
  }

  logger.info(`${loggerPrefix} DOWNGRADE END: ${migrationName}`)
}

module.exports = { up, down }
