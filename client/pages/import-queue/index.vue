<template>
  <div class="page" :class="streamLibraryItem ? 'streaming' : ''">
    <div class="flex items-center mb-4">
      <h1 class="text-2xl">{{ $strings.HeaderImportQueue }}</h1>
      <div class="flex-grow" />

      <!-- Library Filter -->
      <div v-if="libraries.length > 1" class="mr-2">
        <ui-dropdown v-model="selectedLibraryId" :items="libraryItems" small class="max-w-52" @input="libraryFilterChanged" />
      </div>

      <!-- Batch Actions -->
      <ui-btn v-if="selectedItems.length" color="success" small class="mr-2" @click="batchApprove"> {{ $strings.ButtonApproveSelected }} ({{ selectedItems.length }}) </ui-btn>
      <ui-btn v-if="selectedItems.length" color="error" small @click="batchReject"> {{ $strings.ButtonRejectSelected }} ({{ selectedItems.length }}) </ui-btn>
    </div>

    <!-- Stats -->
    <div v-if="queueItems.length" class="mb-4 text-sm text-gray-300">{{ queueItems.length }} {{ queueItems.length === 1 ? 'item' : 'items' }} pending import</div>

    <!-- Queue Items Grid -->
    <div v-if="queueItems.length" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      <import-queue-item-card v-for="item in queueItems" :key="item.id" :item="item" :selected="selectedItems.includes(item.id)" @select="toggleItemSelection" @approve="approveItem" @reject="rejectItem" @update="updateItemMetadata" />
    </div>

    <!-- Empty State -->
    <div v-else class="flex flex-col items-center justify-center py-12">
      <span class="material-icons text-6xl text-gray-500 mb-4">inbox</span>
      <p class="text-xl text-gray-300">{{ $strings.MessageNoItemsInQueue }}</p>
      <p class="text-sm text-gray-400 mt-2">{{ $strings.MessageConfigureWatchedFolder }}</p>
    </div>
  </div>
</template>

<script>
import ImportQueueItemCard from '@/components/cards/ImportQueueItemCard'

export default {
  components: {
    ImportQueueItemCard
  },
  data() {
    return {
      loading: false,
      queueItems: [],
      selectedLibraryId: 'all',
      selectedItems: []
    }
  },
  computed: {
    streamLibraryItem() {
      return this.$store.state.streamLibraryItem
    },
    libraries() {
      return this.$store.state.libraries.libraries || []
    },
    libraryItems() {
      const items = [
        {
          text: this.$strings.LabelAllLibraries,
          value: 'all'
        }
      ]
      this.libraries.forEach((lib) => {
        items.push({
          text: lib.name,
          value: lib.id
        })
      })
      return items
    },
    user() {
      return this.$store.state.user.user
    }
  },
  methods: {
    async loadQueue() {
      this.loading = true
      try {
        const params = {}
        if (this.selectedLibraryId !== 'all') {
          params.library = this.selectedLibraryId
        }

        const response = await this.$axios.$get('/api/import-queue', { params })
        this.queueItems = response.items || []
      } catch (error) {
        console.error('Failed to load import queue', error)
        this.$toast.error(this.$strings.ToastImportQueueLoadFailed)
      }
      this.loading = false
    },
    libraryFilterChanged() {
      this.selectedItems = []
      this.loadQueue()
    },
    toggleItemSelection(itemId) {
      const index = this.selectedItems.indexOf(itemId)
      if (index >= 0) {
        this.selectedItems.splice(index, 1)
      } else {
        this.selectedItems.push(itemId)
      }
    },
    async approveItem(item) {
      try {
        await this.$axios.$post(`/api/import-queue/${item.id}/approve`)
        this.$toast.success(this.$strings.ToastImportApproved)
        this.loadQueue()
      } catch (error) {
        console.error('Failed to approve item', error)
        this.$toast.error(this.$strings.ToastImportApproveFailed)
      }
    },
    async rejectItem(item, deleteFiles = false) {
      try {
        await this.$axios.$post(`/api/import-queue/${item.id}/reject`, { deleteFiles })
        this.$toast.success(this.$strings.ToastImportRejected)
        this.loadQueue()
      } catch (error) {
        console.error('Failed to reject item', error)
        this.$toast.error(this.$strings.ToastImportRejectFailed)
      }
    },
    async updateItemMetadata(item, metadata) {
      try {
        await this.$axios.$patch(`/api/import-queue/${item.id}`, { metadata })
        this.$toast.success(this.$strings.ToastMetadataUpdated)
        // Update local item
        const queueItem = this.queueItems.find((i) => i.id === item.id)
        if (queueItem) {
          queueItem.metadata = { ...queueItem.metadata, ...metadata }
        }
      } catch (error) {
        console.error('Failed to update metadata', error)
        this.$toast.error(this.$strings.ToastMetadataUpdateFailed)
      }
    },
    async batchApprove() {
      if (!this.selectedItems.length) return

      const confirmed = await this.$confirmPrompt(this.$getString('MessageConfirmBatchApprove', [this.selectedItems.length]))
      if (!confirmed) return

      try {
        const response = await this.$axios.$post('/api/import-queue/batch-approve', { ids: this.selectedItems })
        this.$toast.success(this.$getString('ToastBatchApproveSuccess', [response.approved, response.total]))
        this.selectedItems = []
        this.loadQueue()
      } catch (error) {
        console.error('Failed to batch approve', error)
        this.$toast.error(this.$strings.ToastBatchApproveFailed)
      }
    },
    async batchReject() {
      if (!this.selectedItems.length) return

      const confirmed = await this.$confirmPrompt(this.$getString('MessageConfirmBatchReject', [this.selectedItems.length]))
      if (!confirmed) return

      try {
        const response = await this.$axios.$post('/api/import-queue/batch-reject', { ids: this.selectedItems, deleteFiles: false })
        this.$toast.success(this.$getString('ToastBatchRejectSuccess', [response.rejected, response.total]))
        this.selectedItems = []
        this.loadQueue()
      } catch (error) {
        console.error('Failed to batch reject', error)
        this.$toast.error(this.$strings.ToastBatchRejectFailed)
      }
    }
  },
  mounted() {
    if (!this.user.canUpload) {
      this.$router.replace('/')
      return
    }
    this.loadQueue()
  }
}
</script>
