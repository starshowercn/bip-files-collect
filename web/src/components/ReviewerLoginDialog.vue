<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../api/files'
import type { ReviewerSession } from '../api/types'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'success', session: ReviewerSession): void
  (e: 'error', err: unknown): void
}>()

const password = ref('')
const busy = ref(false)
const error = ref('')

async function submit () {
  if (!password.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    emit('success', await api.reviewerLogin(password.value))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败'
    emit('error', e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="modal" style="width:430px">
      <div class="modal-head">
        <h2>文件审核员登录</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="notice info" style="margin-top:0">
          审核员可下载资料进行线下审核，并在线登记「审核通过 / 审核不通过」，不通过时填写不通过原因与修改要求说明。
          审核员不能归档、彻底删除、编辑元数据或维护字典。管理员登录后自动具备审核权限。
        </div>
        <div class="form-row" style="margin-bottom:0">
          <label>审核员口令 <span class="req">*</span></label>
          <input class="input" type="password" v-model="password" @keyup.enter="submit"
            @input="error = ''" placeholder="请输入审核员口令" autofocus autocomplete="off" />
          <div class="hint" :style="{ color: error ? 'var(--danger)' : '' }">
            {{ error || '口令由部署配置维护，可在 deploy/deploy.config.json 修改' }}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn primary" :disabled="busy || !password" @click="submit">
          {{ busy ? '正在登录…' : '登录' }}
        </button>
      </div>
    </div>
  </div>
</template>
