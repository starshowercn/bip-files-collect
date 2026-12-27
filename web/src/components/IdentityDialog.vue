<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ initial?: string; canCancel?: boolean }>()
const emit = defineEmits<{
  (e: 'confirm', name: string): void
  (e: 'close'): void
}>()

const name = ref(props.initial || '')
const error = ref('')

function submit () {
  const v = name.value.trim()
  if (!v) { error.value = '上传人不能为空，请填写真实姓名'; return }
  if (v.length > 64) { error.value = '姓名不能超过 64 个字符'; return }
  emit('confirm', v)
}
</script>

<template>
  <div class="overlay">
    <div class="modal" style="width:450px">
      <div class="modal-head">
        <h2>{{ canCancel ? '切换上传人' : '请填写上传人' }}</h2>
        <button v-if="canCancel" class="x" @click="emit('close')">×</button>
      </div>
      <div class="modal-body">
        <div class="notice info" style="margin-top:0">
          按项目要求，所有操作前需填写上传人姓名。姓名会记录在上传、版本历史、归档与删除日志中。<br />
          普通人员可查看与上传资料；归档、恢复、彻底删除、元数据编辑与字典维护需管理员登录。
        </div>
        <div class="form-row" style="margin-bottom:0">
          <label>上传人姓名 <span class="req">*</span></label>
          <input class="input" v-model="name" @keyup.enter="submit" @input="error = ''"
            placeholder="请输入真实姓名" autofocus autocomplete="off" />
          <div class="hint" :style="{ color: error ? 'var(--danger)' : '' }">
            {{ error || '姓名保存在本浏览器，可在右上角切换；切换后管理员登录状态会清除' }}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button v-if="canCancel" class="btn" @click="emit('close')">取消</button>
        <button class="btn primary" @click="submit">确认</button>
      </div>
    </div>
  </div>
</template>
