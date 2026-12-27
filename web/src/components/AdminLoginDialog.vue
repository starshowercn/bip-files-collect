<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../api/files'
import type { AdminSession } from '../api/types'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'success', session: AdminSession): void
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
    emit('success', await api.adminLogin(password.value))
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
        <h2>管理员登录</h2>
        <button class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="notice" style="margin-top:0">
          登录后可归档、恢复、彻底删除无效文件，编辑文件元数据并维护分类字典。
          管理员令牌由服务端签发并与当前上传人绑定，有效期 8 小时。
        </div>
        <div class="form-row" style="margin-bottom:0">
          <label>管理员口令 <span class="req">*</span></label>
          <input class="input" type="password" v-model="password" @keyup.enter="submit"
            @input="error = ''" placeholder="请输入管理员口令" autofocus autocomplete="off" />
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
