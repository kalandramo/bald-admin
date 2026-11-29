<script lang="ts" setup>
import type { OrgUnit } from "@@/apis/org/type"
import { batchCreateOrgUnitsApi, countOrgUnitsApi, createOrgUnitApi, deleteOrgUnitApi, getOrgUnitApi, listOrgUnitChildrenApi, listOrgUnitsApi, updateOrgUnitApi } from "@@/apis/org"
import { OrgUnitStatus, OrgUnitType } from "@@/apis/org/type"
import { useConfirmAction } from "@@/composables/useConfirmAction"
import { formatDateTime } from "@@/utils/datetime"

defineOptions({ name: "OrgUnits" })

const { handleDelete } = useConfirmAction({ confirmMessage: "确认删除该组织单元？" })

const loading = ref(false)
const tree = ref<OrgUnitRow[]>([])
const dialogVisible = ref(false)
const dialogTitle = ref("")
const submitting = ref(false)
const formRef = useTemplateRef("formRef")
const orgCount = ref(0)
const drawerVisible = ref(false)
const currentOrg = ref<OrgUnit | null>(null)
const batchDialogVisible = ref(false)
const batchText = ref("")
const batchSubmitting = ref(false)

// 枚举选项（值即 protojson 输出的符号名，见 api/protos/identity/v1/org_unit.proto）。
const typeOptions = Object.entries(OrgUnitType)
  .filter(([k]) => k !== "TYPE_UNSPECIFIED")
  .map(([k, v]) => ({ label: k, value: v }))

function defaultForm(): OrgUnit {
  return {
    id: "",
    name: "",
    code: "",
    type: OrgUnitType.TYPE_DEPARTMENT,
    parent_id: "",
    status: OrgUnitStatus.STATUS_ON,
    sort_order: 0,
    leader_id: "",
    remark: "",
    description: ""
  }
}
const form = reactive<OrgUnit>(defaultForm())

const rules = {
  code: [{ required: true, message: "请输入组织编码", trigger: "blur" }],
  name: [{ required: true, message: "请输入组织名称", trigger: "blur" }]
}

// OrgUnitRow 是表格行：契约的 OrgUnit 加上 el-table 懒加载所需的 hasChildren 标记。
type OrgUnitRow = OrgUnit & { hasChildren?: boolean }

const PAGE_SIZE = 20

// fetchList 首屏：只取**根节点分页**（children 不预填）。
//
// 真分页 + 懒加载：后端 ListOrgUnits 返回根节点分页，展开节点时由
// loadChildren 拉取其直接子节点（见 listOrgUnitChildrenApi）。
// 参数名用 grpc-gateway 约定（paging.page_size，与 openapi 生成的一致）。
async function fetchList() {
  loading.value = true
  try {
    const res = await listOrgUnitsApi({ "paging.page_size": PAGE_SIZE })
    // hasChildren 统一置 true：契约未下发该标记，展开后若为空 el-table 显示「暂无数据」。
    tree.value = (res.items || []).map(it => ({ ...it, hasChildren: true }))
  } finally {
    loading.value = false
  }
}

async function fetchCount() {
  const res = await countOrgUnitsApi()
  orgCount.value = res.total ?? 0
}

// loadChildren 是 el-table 的 lazy 回调：用户展开某节点时拉取其**直接子节点**。
//
// 注意 el-table 的 lazy 契约：必须调用 resolve(rows) 结束加载（否则该行一直
// 显示 loading）；rows 为空数组时表格显示「暂无数据」。
async function loadChildren(row: OrgUnitRow, _treeNode: unknown, resolve: (rows: OrgUnitRow[]) => void) {
  if (!row.code) {
    resolve([])
    return
  }
  try {
    const res = await listOrgUnitChildrenApi(row.code, { "paging.page_size": PAGE_SIZE })
    resolve((res.items || []).map(it => ({ ...it, hasChildren: true })))
  } catch {
    // 拉取失败也要 resolve（否则该行卡在 loading）——错误提示由 request 拦截器统一处理。
    resolve([])
  }
}

function handleCreate() {
  Object.assign(form, defaultForm())
  dialogTitle.value = "新增组织单元"
  dialogVisible.value = true
}

function handleEdit(row: OrgUnit) {
  Object.assign(form, { ...row, children: undefined })
  dialogTitle.value = "编辑组织单元"
  dialogVisible.value = true
}

function handleSubmit() {
  formRef.value?.validate(async (valid: boolean) => {
    if (!valid) return
    submitting.value = true
    try {
      if (form.id) {
        await updateOrgUnitApi(form.code!, {
          code: form.code,
          name: form.name,
          type: form.type,
          parent_id: form.parent_id,
          status: form.status,
          sort_order: form.sort_order,
          sort_order_set: true,
          leader_id: form.leader_id,
          remark: form.remark,
          description: form.description
        })
      } else {
        await createOrgUnitApi({
          code: form.code,
          name: form.name,
          type: form.type,
          parent_id: form.parent_id,
          status: form.status,
          sort_order: form.sort_order,
          leader_id: form.leader_id,
          remark: form.remark,
          description: form.description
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

function handleDeleteAction(row: OrgUnit) {
  handleDelete(() => deleteOrgUnitApi(row.code!), () => {
    fetchList()
    fetchCount()
  })
}

async function handleViewDetail(row: OrgUnit) {
  try {
    const res = await getOrgUnitApi(row.code!)
    currentOrg.value = res.org_unit ?? row
    drawerVisible.value = true
  } catch {
    currentOrg.value = row
    drawerVisible.value = true
  }
}

function handleBatchCreate() {
  batchText.value = ""
  batchDialogVisible.value = true
}

// 每行一条：编码,名称[,类型[,父级编码]]，类型用枚举符号名（如 TYPE_DEPARTMENT）
function parseBatchLines(text: string): { items: OrgUnit[], badLines: number[] } {
  const validTypes = new Set<string>(Object.values(OrgUnitType))
  const items: OrgUnit[] = []
  const badLines: number[] = []
  text
    .split("\n")
    .map(line => line.trim())
    .forEach((line, index) => {
      if (!line) return
      const [code, name, type, parentId] = line.split(",").map(part => part.trim())
      if (!code || !name || (type && !validTypes.has(type))) {
        badLines.push(index + 1)
        return
      }
      items.push({
        code,
        name,
        type: (type as OrgUnit["type"]) || OrgUnitType.TYPE_DEPARTMENT,
        parent_id: parentId || "",
        status: OrgUnitStatus.STATUS_ON,
        sort_order: 0
      })
    })
  return { items, badLines }
}

async function handleBatchSubmit() {
  const { items, badLines } = parseBatchLines(batchText.value)
  if (badLines.length > 0) {
    ElMessage.warning(`第 ${badLines.join("、")} 行格式有误（需 编码,名称[,类型[,父级编码]]，类型用 TYPE_* 枚举名）`)
    return
  }
  if (items.length === 0) {
    ElMessage.warning("请至少填写一条组织单元")
    return
  }
  batchSubmitting.value = true
  try {
    const res = await batchCreateOrgUnitsApi({ items })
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
  return status === OrgUnitStatus.STATUS_ON
    ? { type: "success" as const, label: "启用" }
    : { type: "info" as const, label: "禁用" }
}

// typeLabel 把枚举符号名映射为中文标签。
//
// 为什么不直接显示原始枚举：`TYPE_DEPARTMENT`（15 字符）比迁移前的
// `DEPARTMENT` 长，写死列宽会折行；且裸符号名对使用者不友好。对齐
// tenants/index.vue 的既有惯例（枚举列用中文标签、不写死 width）。
function typeLabel(type?: string) {
  const labels: Record<string, string> = {
    TYPE_COMPANY: "公司",
    TYPE_DIVISION: "分部",
    TYPE_DEPARTMENT: "部门",
    TYPE_TEAM: "团队",
    TYPE_PROJECT: "项目",
    TYPE_COMMITTEE: "委员会",
    TYPE_REGION: "区域",
    TYPE_SUBSIDIARY: "子公司",
    TYPE_BRANCH: "分支机构",
    TYPE_OTHER: "其他"
  }
  return labels[type ?? ""] || type || "-"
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
        新增组织单元
      </el-button>
      <el-button @click="handleBatchCreate">
        批量创建
      </el-button>
      <span class="count-hint">组织单元总数 {{ orgCount }}</span>
    </el-card>
    <el-card shadow="never">
      <el-table
        v-loading="loading"
        :data="tree"
        row-key="code"
        border
        stripe
        lazy
        :load="loadChildren"
        :tree-props="{ children: 'children', hasChildren: 'hasChildren' }"
      >
        <el-table-column prop="name" label="组织名称" />
        <el-table-column prop="code" label="编码" align="center" />
        <el-table-column label="类型" align="center">
          <template #default="{ row }">
            {{ typeLabel(row.type) }}
          </template>
        </el-table-column>
        <el-table-column prop="leader_name" label="负责人" align="center" />
        <el-table-column label="状态" align="center" width="80">
          <template #default="{ row }">
            <el-tag :type="statusTag(row.status).type" size="small">
              {{ statusTag(row.status).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sort_order" label="排序" align="center" width="70" />
        <el-table-column label="操作" align="center" width="240">
          <template #default="{ row }">
            <el-button type="primary" link @click="handleViewDetail(row as OrgUnit)">
              详情
            </el-button>
            <el-button type="primary" link @click="handleEdit(row as OrgUnit)">
              编辑
            </el-button>
            <el-button type="danger" link @click="handleDeleteAction(row as OrgUnit)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="550px" :close-on-click-modal="false">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="100px">
        <el-form-item label="组织编码" prop="code">
          <el-input v-model="form.code" placeholder="如 dept-rd" :disabled="!!form.id" />
        </el-form-item>
        <el-form-item label="组织名称" prop="name">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="类型" prop="type">
          <el-select v-model="form.type" placeholder="选择组织类型">
            <el-option v-for="opt in typeOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="父级编码" prop="parent_id">
          <el-input v-model="form.parent_id" placeholder="留空为根节点" />
        </el-form-item>
        <el-form-item label="负责人ID" prop="leader_id">
          <el-input v-model="form.leader_id" />
        </el-form-item>
        <el-form-item label="状态" prop="status">
          <el-radio-group v-model="form.status">
            <el-radio :value="OrgUnitStatus.STATUS_ON">
              启用
            </el-radio>
            <el-radio :value="OrgUnitStatus.STATUS_OFF">
              禁用
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="排序" prop="sort_order">
          <el-input-number v-model="form.sort_order" :min="0" />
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
    <el-drawer v-model="drawerVisible" title="组织单元详情" size="500px">
      <el-descriptions v-if="currentOrg" :column="1" border>
        <el-descriptions-item label="编码">
          {{ currentOrg.code }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ currentOrg.name }}
        </el-descriptions-item>
        <el-descriptions-item label="类型">
          {{ typeLabel(currentOrg.type) }}
        </el-descriptions-item>
        <el-descriptions-item label="父级编码">
          {{ currentOrg.parent_id || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="路径">
          {{ currentOrg.path || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="负责人">
          {{ currentOrg.leader_name || currentOrg.leader_id || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="statusTag(currentOrg.status).type" size="small">
            {{ statusTag(currentOrg.status).label }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="排序">
          {{ currentOrg.sort_order }}
        </el-descriptions-item>
        <el-descriptions-item label="备注">
          {{ currentOrg.remark || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ currentOrg.description || "-" }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ formatDateTime(currentOrg.created_at) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ formatDateTime(currentOrg.updated_at) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-drawer>

    <!-- 批量创建弹窗 -->
    <el-dialog v-model="batchDialogVisible" title="批量创建组织单元" width="560px" :close-on-click-modal="false">
      <el-input
        v-model="batchText"
        type="textarea"
        :rows="8"
        placeholder="每行一条：编码,名称[,类型[,父级编码]]，类型用 TYPE_* 枚举名，默认 TYPE_DEPARTMENT&#10;例：&#10;dept-rd,研发部&#10;dept-rd-front,前端组,TYPE_TEAM,dept-rd"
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
