<script lang="ts" setup>
import { useConfirmAction } from "@@/composables/useConfirmAction"
import { secretServiceDeleteSecret, secretServiceGetSecret } from "@/api/generated/secret-service"

defineOptions({ name: "SystemSecrets" })

const { handleDelete } = useConfirmAction({ confirmMessage: "确认删除该机密？" })

// secret 域无列表 RPC（受限资源，按 ID 检索）：种子机密如 s-db-pwd / s-api-key。
const loading = ref(false)
const secretId = ref("")
const current = ref<{ id?: string, content?: string, viewer?: string } | null>(null)
const reveal = ref(false)

async function handleGet() {
  const id = secretId.value.trim()
  if (!id) {
    ElMessage.warning("请输入机密 ID")
    return
  }
  loading.value = true
  reveal.value = false
  try {
    current.value = await secretServiceGetSecret(id)
  } finally {
    loading.value = false
  }
}

function handleDeleteAction() {
  const id = current.value?.id
  if (!id) return
  handleDelete(() => secretServiceDeleteSecret(id), () => {
    current.value = null
    secretId.value = ""
    ElMessage.success("已删除")
  })
}
</script>

<template>
  <div class="app-container">
    <el-card shadow="never" class="search-wrapper">
      <el-form :inline="true" @submit.prevent="handleGet">
        <el-form-item label="机密 ID">
          <el-input v-model="secretId" placeholder="如 s-db-pwd" clearable @keyup.enter="handleGet" @clear="current = null" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="handleGet">
            查询
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>
    <el-card v-if="current" shadow="never">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="ID">
          {{ current.id }}
        </el-descriptions-item>
        <el-descriptions-item label="内容">
          <span v-if="reveal" class="secret-content">{{ current.content }}</span>
          <span v-else>••••••••</span>
          <el-button type="primary" link @click="reveal = !reveal">
            {{ reveal ? "隐藏" : "显示" }}
          </el-button>
        </el-descriptions-item>
        <el-descriptions-item label="最近查看者">
          {{ current.viewer || "-" }}
        </el-descriptions-item>
      </el-descriptions>
      <el-button type="danger" class="delete-btn" @click="handleDeleteAction">
        删除该机密
      </el-button>
    </el-card>
    <el-empty v-else description="输入机密 ID 查询（该服务为受限资源，无列表接口）" />
  </div>
</template>

<style lang="scss" scoped>
.app-container {
  padding: 20px;
}
.search-wrapper {
  margin-bottom: 20px;
}
.secret-content {
  word-break: break-all;
}
.delete-btn {
  margin-top: 16px;
}
</style>
