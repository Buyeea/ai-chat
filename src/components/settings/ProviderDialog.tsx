import { useId, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { probeProviderCapabilities } from '../../services/api/probe.js'
import { addProvider, guessProviderCapabilities, updateProvider } from '../../services/settings.js'
import { isWebUrl } from '../../utils/url.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

export type ProviderDraft = {
  /** null 表示新增 */
  id: string | null
  /** 由复制打开：预填原服务商，确定后才新增 */
  copy: boolean
  name: string
  baseUrl: string
  apiKey: string
}

export const EMPTY_PROVIDER_DRAFT: ProviderDraft = {
  id: null,
  copy: false,
  name: '',
  baseUrl: '',
  apiKey: '',
}

/** 卡片只显示掩码，避免完整密钥直接暴露在界面上；编辑弹窗中可查看和修改。 */
export const maskApiKey = (apiKey: string) =>
  apiKey.length <= 8
    ? '*'.repeat(apiKey.length)
    : `${apiKey.slice(0, 3)}${'*'.repeat(6)}${apiKey.slice(-4)}`

/**
 * 服务商新增、编辑与复制的弹窗：自包含表单状态，保存前实际探测语音能力。
 * 父组件用 key 重新挂载来切换编辑对象。
 */
export const ProviderDialog = ({
  initial,
  onClose,
}: {
  initial: ProviderDraft
  onClose: () => void
}) => {
  const t = useTranslate()
  const formId = useId()
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<TranslationKey | null>(null)
  const [saving, setSaving] = useState(false)

  const onChange = (update: Partial<ProviderDraft>) => {
    setError(null)
    setDraft((current) => ({ ...current, ...update }))
  }

  /** 保存前实际探测语音能力：有 Key 时按接口结果，没填 Key 时先按地址估计 */
  const submit = async () => {
    if (saving) {
      return
    }
    const name = draft.name.trim()
    const baseUrl = draft.baseUrl.trim()
    if (!name) {
      setError('providerNameRequired')
      return
    }
    if (!isWebUrl(baseUrl)) {
      setError('providerBaseUrlInvalid')
      return
    }
    const values = { name, baseUrl, apiKey: draft.apiKey.trim() }
    setSaving(true)
    try {
      const capabilities = values.apiKey
        ? await probeProviderCapabilities(values)
        : guessProviderCapabilities(baseUrl)
      if (draft.id === null) {
        addProvider(values, capabilities)
      } else {
        updateProvider(draft.id, values, capabilities)
      }
      showToast({ key: 'providerSaved' })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={
        draft.copy
          ? t('providerCopyTitle')
          : draft.id === null
            ? t('providerAddTitle')
            : t('providerEditTitle')
      }
      className={styles.configDialog}
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose} disabled={saving}>
            {t('cancel')}
          </Button>
          <Button type="submit" form={formId} size="m" disabled={saving}>
            {saving ? t('providerProbing') : t('confirm')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className={styles.configForm}
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('providerNameLabel')}</span>
          <input
            className={styles.configInput}
            value={draft.name}
            placeholder={t('providerNamePlaceholder')}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </label>
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('providerBaseUrlLabel')}</span>
          <input
            className={styles.configInput}
            value={draft.baseUrl}
            placeholder={t('providerBaseUrlPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            onChange={(event) => onChange({ baseUrl: event.target.value })}
          />
        </label>
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('providerApiKeyLabel')}</span>
          <input
            className={styles.configInput}
            value={draft.apiKey}
            placeholder={t('providerApiKeyPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange({ apiKey: event.target.value })}
          />
        </label>
        {error ? (
          <div className={styles.error} role="alert">
            {t(error)}
          </div>
        ) : null}
      </form>
    </Modal>
  )
}
