<template>
  <modals-modal v-model="show" name="filesystem-browser" :width="800" :height="600" :processing="processing">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden">
        <p class="text-3xl text-white truncate">{{ $strings.HeaderFilesystemBrowser || 'Browse Server Filesystem' }}</p>
      </div>
    </template>
    <div class="p-4 w-full text-sm py-2 rounded-lg bg-bg shadow-lg border border-black-300 relative overflow-hidden" style="min-height: 400px; max-height: calc(80vh - 200px)">
      <!-- Breadcrumb navigation -->
      <div class="flex items-center mb-4 pb-2 border-b border-white/10">
        <span class="material-symbols text-lg mr-2">folder</span>
        <p class="text-sm font-mono truncate flex-grow">{{ currentPath || 'Loading...' }}</p>
        <ui-btn v-if="parentPath" small @click="navigateToParent" class="ml-2">
          <span class="material-symbols text-sm">arrow_upward</span>
          {{ $strings.ButtonUp || 'Up' }}
        </ui-btn>
      </div>

      <!-- Loading state -->
      <div v-if="loading" class="flex items-center justify-center py-12">
        <ui-loading-indicator />
      </div>

      <!-- Error state -->
      <widgets-alert v-else-if="error" type="error" class="mb-4">
        <p>{{ error }}</p>
      </widgets-alert>

      <!-- File/folder list -->
      <div v-else class="overflow-y-auto" style="max-height: calc(80vh - 350px)">
        <table class="w-full">
          <thead>
            <tr class="bg-primary/20">
              <th class="text-left p-2 w-8"></th>
              <th class="text-left p-2">{{ $strings.LabelName || 'Name' }}</th>
              <th class="text-left p-2 w-24">{{ $strings.LabelType || 'Type' }}</th>
              <th class="text-left p-2 w-32">{{ $strings.LabelSize || 'Size' }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.path" class="hover:bg-primary/10 cursor-pointer" @click="handleItemClick(item)">
              <td class="p-2">
                <input v-if="item.type === 'file'" type="checkbox" v-model="selectedPaths" :value="item.path" @click.stop class="form-checkbox" />
                <span v-else></span>
              </td>
              <td class="p-2">
                <div class="flex items-center">
                  <span class="material-symbols text-lg mr-2">{{ item.type === 'directory' ? 'folder' : 'insert_drive_file' }}</span>
                  <span>{{ item.name }}</span>
                </div>
              </td>
              <td class="p-2 text-gray-400">{{ item.type }}</td>
              <td class="p-2 text-gray-400">{{ item.type === 'file' ? $bytesPretty(item.size) : '-' }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="!items.length" class="text-center py-8 text-gray-400">
          <p>{{ $strings.MessageNoFiles || 'No files or folders found' }}</p>
        </div>
      </div>

      <!-- Selected files info -->
      <div v-if="selectedPaths.length" class="mt-4 p-2 bg-primary/20 rounded">
        <p class="text-sm">{{ selectedPaths.length === 1 ? '1 file selected' : `${selectedPaths.length} files selected` }}</p>
        <div class="mt-2">
          <label class="flex items-center cursor-pointer">
            <input type="checkbox" v-model="moveFiles" class="form-checkbox" />
            <span class="ml-2 text-sm">{{ $strings.LabelMoveFiles || 'Move files (remove originals)' }}</span>
          </label>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center px-4 py-2">
        <ui-btn color="primary" :disabled="!selectedPaths.length" @click="selectFiles">{{ $strings.ButtonSelectFiles || 'Select Files' }}</ui-btn>
        <ui-btn v-if="currentFolderItem" color="success" @click="selectFolder" class="ml-2">{{ $strings.ButtonSelectFolder || 'Select Folder' }}</ui-btn>
        <div class="flex-grow" />
        <ui-btn @click="show = false">{{ $strings.ButtonCancel }}</ui-btn>
      </div>
    </template>
  </modals-modal>
</template>

<script>
export default {
  props: {
    value: Boolean
  },
  data() {
    return {
      loading: false,
      processing: false,
      error: '',
      currentPath: '',
      parentPath: null,
      items: [],
      selectedPaths: [],
      moveFiles: false
    }
  },
  computed: {
    show: {
      get() {
        return this.value
      },
      set(val) {
        this.$emit('input', val)
      }
    },
    currentFolderItem() {
      if (!this.currentPath) return null
      return {
        name: this.currentPath.split('/').pop() || this.currentPath,
        path: this.currentPath,
        type: 'directory'
      }
    }
  },
  methods: {
    async browse(path = null) {
      this.loading = true
      this.error = ''

      try {
        const params = path ? { path } : {}
        const response = await this.$axios.$get('/api/filesystem/browse', { params })

        this.currentPath = response.currentPath
        this.parentPath = response.parentPath
        this.items = response.items
        this.selectedPaths = []
      } catch (error) {
        console.error('Failed to browse filesystem:', error)
        this.error = error.response?.data || 'Failed to browse filesystem'
      } finally {
        this.loading = false
      }
    },
    navigateToParent() {
      if (this.parentPath) {
        this.browse(this.parentPath)
      }
    },
    handleItemClick(item) {
      if (item.type === 'directory') {
        this.browse(item.path)
      } else {
        // Toggle file selection
        const index = this.selectedPaths.indexOf(item.path)
        if (index > -1) {
          this.selectedPaths.splice(index, 1)
        } else {
          this.selectedPaths.push(item.path)
        }
      }
    },
    selectFiles() {
      if (this.selectedPaths.length) {
        this.$emit('select', { paths: this.selectedPaths, moveFiles: this.moveFiles })
        this.show = false
      }
    },
    selectFolder() {
      if (this.currentPath) {
        this.$emit('select', { paths: [this.currentPath], moveFiles: this.moveFiles })
        this.show = false
      }
    },
    reset() {
      this.currentPath = ''
      this.parentPath = null
      this.items = []
      this.selectedPaths = []
      this.moveFiles = false
      this.error = ''
    }
  },
  watch: {
    show(newVal) {
      if (newVal) {
        this.reset()
        this.browse()
      }
    }
  }
}
</script>
