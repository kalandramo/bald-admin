<script lang="ts" setup>
import type { Position } from "@@/apis/org/type"
import { batchCreatePositionsApi, countPositionsApi, createPositionApi, deletePositionApi, getPositionApi, listPositionsApi, updatePositionApi } from "@@/apis/org"
import { PositionStatus, PositionType } from "@@/apis/org/type"
import { useConfirmAction } from "@@/composables/useConfirmAction"
import { formatDateTime } from "@@/utils/datetime"

defineOptions({ name: "OrgPositions" })

const { handleDelete } = useConfirmAction({ confirmMessage: "确认删除该岗位？" })

const loading = ref(false)
const list = ref<Position[]>([])
const dialogVisible = ref(false)
const dialogTitle = ref("")
const submitting = ref(false)
const formRef = useTemplateRef("formRef")
const positionCount = ref(0)
const drawerVisible = ref(false)
const currentPosition = ref<Position | null>(null)
const batchDialogVisible = ref(false)
const batchText = ref("")
const batchSubmitting = ref(false)

// 枚举选项（值即 protojson 输出的符号名）。
const typeOptions = Object.entries(PositionType)
  .filter(([k]) => k !== "TYPE_UNSPECIFIED")
  .map(([k, v]) => ({ label: k, value: v }))

function defaultForm(): Position {
  return {
    id: "",
    name: "",
    code: "",
    headcount: 0,
    status: PositionStatus.STATUS_ON,
    type: PositionType.TYPE_REGULAR,
    org_unit_id: "",
    reports_to_position_id: "",
    job_family: "",
    job_grade: "",
    level: 0,
    is_key_position: false,
    remark: ""
  }
}
const form = reactive<Position>(defaultForm())

const rules = {
  code: [{ required: true, message: "请输入岗位编码", trigger: "blur" }],
  name: [{ required: true, message: "请输入岗位名称", trigger: "blur" }]
}

async function fetchList() {
  loading.value = true
  try {
    const res = await listPositionsApi()
    list.value = res.items || []
  } finally {
    loading.value = false
  }
}

async function fetchCount() {
  const res = await countPositionsApi()
  positionCount.value = res.total ?? 0
}

function handleCreate() {
  Object.assign(form, defaultForm())
  dialogTitle.value = "新增岗位"
  dialogVisible.value = true
}

function handleEdit(row: Position) {
  Object.assign(form, row)
  dialogTitle.value = "编辑岗位"
  dialogVisible.value = true
}

function handleSubmit() {
  formRef.value?.validate(async (valid: boolean) => {
    if (!valid) return
    submitting.value = true
    try {
      if (form.id) {
        await updatePositionApi(form.code!, {
          code: form.code,
          name: form.name,
          headcount: form.headcount,
          headcount_set: true,
          status: form.status,
          type: form.type,
          org_unit_id: form.org_unit_id,
          reports_to_position_id: form.reports_to_position_id,
          job_family: form.job_family,
          job_grade: form.job_grade,
          level: form.level,
          level_set: true,
          is_key_position: form.is_key_position,
          is_key_position_set: true,
          sort_order: form.sort_order,
          sort_order_set: true,
          remark: form.remark
        })
      } else {
        await createPositionApi({
          code: form.code,
          name: form.name,
          headcount: form.headcount,
          status: form.status,
          type: form.type,
          org_unit_id: form.org_unit_id,
          reports_to_position_id: form.reports_to_position_id,
          job_family: form.job_family,
          job_grade: form.job_grade,
          level: form.level,
          is_key_position: form.is_key_position,
          sort_order: form.sort_order,
          remark: form.remark
        })
      }
      ElMessage.success("保存成功")
      dialogVisible.value = false
      fetchList()
      fetchCount()
    } finally {
      submitting.value = false
    }
  })
}

function handleDeleteAction(row: Position) {
  handleDelete(() => deletePositionApi(row.code!), () => {
    fetchList()
    fetchCount()
  })
}

async function handleViewDetail(row: Position) {
  try {
    const res = await getPositionApi(row.code!)
    currentPosition.value = res.position ?? row
    drawerVisible.value = true
  } catch {
    currentPosition.value = row
    drawerVisible.value = true
  }
}

function handleBatchCreate() {
  batchText.value = ""
  batchDialogVisible.value = true
}

// 每行一条：编码,名称[,类型[,编制]]，类型用枚举符号名（如 TYPE_REGULAR）
function parseBatchLines(text: string): { items: Position[], badLines: number[] } {
  const validTypes = new Set<string>(Object.values(PositionType))
  const items: Position[] = []
  const badLines: number[] = []
  text
    .split("\n")
    .map(line => line.trim())
    .forEach((line, index) => {
      if (!line) return
      const [code, name, type, headcount] = line.split(",").map(part => part.trim())
      if (!code || !name || (type && !validTypes.has(type))) {
        badLines.push(index + 1)
        return
      }
      items.push({
        code,
        name,
        type: (type as Position["type"]) || PositionType.TYPE_REGULAR,
        headcount: headcount ? Number.parseInt(headcount, 10) || 0 : 0,
        status: PositionStatus.STATUS_ON,
        sort_order: 0
      })
    })
  return { items, badLines }
}

async function handleBatchSubmit() {
  const { items, badLines } = parseBatchLines(batchText.value)
  if (badLines.length > 0) {
    ElMessage.warning(`第 ${badLines.join("、")} 行格式有误（需 编码,名称[,类型[,编制]]，类型用 TYPE_* 枚举名）`)
    return
  }
  if (items.length === 0) {
    ElMessage.warning("请至少填写一个岗位")
    return
  }
  batchSubmitting.value = true
  try {
    const res = await batchCreatePositionsApi({ items })
    const createdCount = res.created?.length ?? 0
    const failedCount = res.failed?.length ?? 0
    if (failedCount > 0) {
      ElMessage.warning(`创建成功 ${createdCount} 条，失败 ${failedCount} 条：${res.failed?.join("、")}`)
    } else {
      ElMessage.success(`批量创建成功 ${createdCount} 条`)
    }
    batchDialogVisible.value = false
    fetchList()
    fetchCount()
  } finally {
    batchSubmitting.value = false
  }
}

function statusTag(status?: string) {
  return status === PositionStatus.STATUS_ON
    ? { type: "success" as const, label: "启用" }
    : { type: "info" as const, label: "禁用" }
}

onMounted(() => {
  fetchList()
  fetchCount()
})
</script>

<template>
  <div class="app-container">
    <el-card shadow="never" class="search-wrapper">
      <el-button type="primary" @click="handleCreate">
        新增岗位
      </el-button>
      <el-button @click="handleBatchCreate">
        批量创建
      </el-button>
      <span class="count-hint">岗位总数 {{ positionCount }}</span>
    </el-card>
    <el-card shadow="never">
      <el-table v-loading="loading" :data="list" border stripe>
        <el-table-column prop="name" label="岗位名称" />
        <el-table-column prop="code" label="编码" align="center" />
        <el-table-column prop="org_unit_name" label="所属组织" align="center" />
        <el-table-column prop="reports_to_position_name" label="汇报岗位" align="center" />
        <el-table-column prop="headcount" label="编制" align="center" width="70" />
        <el-table-column prop="level" label="层级" align="center" width="70" />
        <el-table-column label="关键岗位" align="center" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.is_key_position" type="warning" size="small">
              是
            </el-tag>
            <span v-else>否</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" align="center" width="80">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status).type" size="small">
              {{ statusTag(row.status).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" align="center" width="240">
          <template #default="{ row }">
            <el-button type="primary" link @click="handleViewDetail(row as Position)">
              详情
            </el-button>
            <el-button type="primary" link @click="handleEdit(row as Position)">
              编辑
            </el-button>
            <el-button type="danger" link @click="handleDeleteAction(row as Position)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="600px" :close-on-click-modal="false">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item label="岗位编码" prop="code">
          <el-input v-model="form.code" placeholder="如 pos-backend" :disabled="!!form.id" />
        </el-form-item>
        <el-form-item label="岗位名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="所属组织编码" prop="org_unit_id">
          <el-input v-model="form.org_unit_id" placeholder="填组织 code" />
        </el-form-item>
        <el-form-item label="汇报岗位编码" prop="reports_to_position_id">
          <el-input v-model="form.reports_to_position_id" placeholder="填岗位 code，可空" />
        </el-form-item>
        <el-form-item label="类型" prop="type">
          <el-select v-model="form.type" placeholder="选择职位类型">
            <el-option v-for="opt in typeOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="编制" prop="headcount">
          <el-input-number v-model="form.headcount" :min="0" />
        </el-form-item>
        <el-form-item label="层级" prop="level">
          <el-input-number v-model="form.level" :min="0" />
        </el-form-item>
        <el-form-item label="职族" prop="job_family">
          <el-input v-model="form.job_family" />
        </el-form-item>
        <el-form-item label="职级" prop="job_grade">
          <el-input v-model="form.job_grade" />
        </el-form-item>
        <el-form-item label="关键岗位" prop="is_key_position">
          <el-switch v-model="form.is_key_position" />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-radio-group v-model="form.status">
            <el-radio :value="PositionStatus.STATUS_ON">
              启用
            </el-radio>
            <el-radio :value="PositionStatus.STATUS_OFF">
              禁用
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注" prop="remark">
          <el-input v-model="form.remark" type="textarea" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">
          确定
        </el-button>
      </template>
    </el-dialog>

    <!-- 详情抽屉 -->
    <el-drawer v-model="drawerVisible" title="岗位详情" size="500px">
      <el-descriptions v-if="currentPosition" :column="1" border>
        <el-descriptions-item label="编码">
          {{ currentPosition.code }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ currentPosition.name }}
        </el-descriptions-item>
        <el-descriptions-item label="类型">
          {{ currentPosition.type || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="所属组织">
          {{ currentPosition.org_unit_name || currentPosition.org_unit_id || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="汇报岗位">
          {{ currentPosition.reports_to_position_name || currentPosition.reports_to_position_id || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="编制">
          {{ currentPosition.headcount }}
        </el-descriptions-item>
        <el-descriptions-item label="层级">
          {{ currentPosition.level ?? "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="职族">
          {{ currentPosition.job_family || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="职级">
          {{ currentPosition.job_grade || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="关键岗位">
          {{ currentPosition.is_key_position ? "是" : "否" }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="statusTag(currentPosition.status).type" size="small">
            {{ statusTag(currentPosition.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="备注">
          {{ currentPosition.remark || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ currentPosition.description || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ formatDateTime(currentPosition.created_at) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ formatDateTime(currentPosition.updated_at) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-drawer>

    <!-- 批量创建弹窗 -->
    <el-dialog v-model="batchDialogVisible" title="批量创建岗位" width="560px" :close-on-click-modal="false">
      <el-input
        v-model="batchText"
        type="textarea"
        :rows="8"
        placeholder="每行一条：编码,名称[,类型[,编制]]，类型用 TYPE_* 枚举名，默认 TYPE_REGULAR&#10;例：&#10;pos-backend,后端工程师&#10;pos-backend-senior,高级后端工程师,TYPE_SENIOR,5"
      />
      <template #footer>
        <el-button @click="batchDialogVisible = false">
          取消
        </el-button>
        <el-button type="primary" :loading="batchSubmitting" @click="handleBatchSubmit">
          确定
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style lang="scss" scoped>
.app-container {
  padding: 20px;
}
.search-wrapper {
  margin-bottom: 20px;
}
.count-hint {
  margin-left: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
