<template>
  <div class="relative w-full border border-white/10 shadow-lg rounded-md bg-primary/10 hover:bg-primary/20 transition-colors">
    <!-- Selection Checkbox -->
    <div class="absolute top-2 left-2 z-10">
      <input type="checkbox" :checked="selected" class="w-5 h-5 cursor-pointer" @change="$emit('select', item.id)" />
    </div>

    <div class="p-4 pt-8">
      <!-- Metadata Section -->
      <div class="mb-4">
        <div class="mb-2">
          <ui-text-input-with-label v-model="localMetadata.title" :label="$strings.LabelTitle" @input="metadataChanged" />
        </div>
        <div class="mb-2">
          <ui-text-input-with-label v-model="localMetadata.author" :label="$strings.LabelAuthor" @input="metadataChanged" />
        </div>
        <div class="mb-2">
          <ui-text-input-with-label v-model="localMetadata.series" :label="$strings.LabelSeries" note="(optional)" @input="metadataChanged" />
        </div>
      </div>

      <!-- File Info -->
      <div class="mb-4 text-xs text-gray-400">
        <div class="flex items-center mb-1">
          <span class="material-icons text-sm mr-1">folder</span>
          <span class="truncate" :title="item.path">{{ item.path }}</span>
        </div>
        <div class="flex items-center justify-between">
          <div class="flex items-center">
            <span class="material-icons text-sm mr-1">description</span>
            <span>{{ item.fileCount }} {{ item.fileCount === 1 ? 'file' : 'files' }}</span>
          </div>
          <div class="flex items-center">
            <span class="material-icons text-sm mr-1">storage</span>
            <span>{{ $bytesPretty(item.totalSize) }}</span>
          </div>
        </div>
        <div class="flex items-center mt-1">
          <span class="material-icons text-sm mr-1">schedule</span>
          <span>{{ $formatDate(item.detectedAt, 'MMM dd, yyyy HH:mm') }}</span>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="flex gap-2">
        <ui-btn color="success" small class="flex-1" @click="$emit('approve', item)">
          <span class="material-icons text-sm mr-1">check</span>
          {{ $strings.ButtonApprove }}
        </ui-btn>
        <ui-btn color="error" small class="flex-1" @click="confirmReject">
          <span class="material-icons text-sm mr-1">close</span>
          {{ $strings.ButtonReject }}
        </ui-btn>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  props: {
    item: {
      type: Object,
      required: true
    },
    selected: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      localMetadata: {
        title: '',
        author: '',
        series: '',
        narrator: ''
      },
      metadataUpdateTimeout: null
    }
  },
  methods: {
    metadataChanged() {
      // Debounce metadata updates
      clearTimeout(this.metadataUpdateTimeout)
      this.metadataUpdateTimeout = setTimeout(() => {
        this.$emit('update', this.item, this.localMetadata)
      }, 1000)
    },
    async confirmReject() {
      const deleteFiles = await this.$confirmPrompt(this.$strings.MessageConfirmRejectImport, [
        {
          text: this.$strings.ButtonRejectAndDelete,
          value: true,
          type: 'error'
        },
        {
          text: this.$strings.ButtonRejectKeepFiles,
          value: false,
          type: 'primary'
        }
      ])

      if (deleteFiles !== null) {
        this.$emit('reject', this.item, deleteFiles)
      }
    }
  },
  mounted() {
    // Initialize local metadata from item
    if (this.item.metadata) {
      this.localMetadata = { ...this.localMetadata, ...this.item.metadata }
    }
  }
}
</script>
