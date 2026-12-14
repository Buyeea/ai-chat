import clsx from 'clsx'
import { useId, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { probeProviderCapabilities } from '../../services/api/probe.js'
import {
  addProvider,
  guessProviderCapabilities,
  removeProvider,
  updateProvider,
  useSettings,
  type Provider,
} from '../../services/settings.js'
import { isWebUrl } from '../../utils/url.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconCopyOutline16,
  IconEditOutline16,
  IconPlusOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

type ProviderDraft = {
  /** null 表示新增 */
  id: string | null
  /** 由复制打开：预填原服务商，确定后才新增 */
  copy: boolean
  name: string
  baseUrl: string
  apiKey: string
}

const EMPTY_DRAFT: ProviderDraft = { id: null, copy: false, name: '', baseUrl: '', apiKey: '' }

/** 卡片只显示掩码，避免完整密钥直接暴露在界面上；编辑弹窗中可查看和修改。 */
const maskApiKey = (apiKey: string) =>
  apiKey.length <= 8
    ? '*'.repeat(apiKey.length)
    : `${apiKey.slice(0, 3)}${'*'.repeat(6)}${apiKey.slice(-4)}`

/** 模型服务商：本地保存的配置清单，支持新增、编辑、复制和删除。 */
export const ProviderSettings = () => {
  const t = useTranslate()
  const providers = useSettings((state) => state.providers)
  const [draft, setDraft] = useState<ProviderDraft | null>(null)
  const [error, setError] = useState<TranslationKey | null>(null)
  const [saving, setSaving] = useState(false)

  const openAdd = () => {
    setError(null)
    setDraft(EMPTY_DRAFT)
  }

  const openEdit = (provider: Provider) => {
    setError(null)
    setDraft({ ...provider, copy: false })
  }

  /** 复制只预填表单，确定后才新增 */
  const openCopy = (provider: Provider) => {
    setError(null)
    setDraft({
      ...provider,
      id: null,
      copy: true,
      name: t('providerCopyName', { name: provider.name }),
    })
  }

  const close = () => {
    setDraft(null)
    setError(null)
  }

  /** 保存前实际探测语音能力：有 Key 时按接口结果，没填 Key 时先按地址估计 */
  const submit = async () => {
    if (!draft || saving) {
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
      close()
      showToast({ key: 'providerSaved' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className={styles.configToolbar}>
        <div className={styles.configDescription}>{t('providerDescription')}</div>
        <Button variant="outlined" size="m" className={styles.cellButton} onClick={openAdd}>
          <IconPlusOutline16 />
          {t('providerAdd')}
        </Button>
      </div>
      {providers.length === 0 ? (
        <div className={styles.configEmpty}>{t('providerEmpty')}</div>
      ) : (
        <div className={styles.configList}>
          {providers.map((provider) => (
            <div key={provider.id} className={styles.configCard}>
              <div className={styles.configCardHeader}>
                <div className={styles.configName} title={provider.name}>
                  {provider.name}
                </div>
                <div className={styles.configActions}>
                  <IconButton
                    icon={<IconEditOutline16 />}
                    tooltip={t('providerEdit')}
                    onClick={() => openEdit(provider)}
                  />
                  <IconButton
                    icon={<IconCopyOutline16 />}
                    tooltip={t('copy')}
                    onClick={() => openCopy(provider)}
                  />
                  <IconButton
                    icon={<IconTrashOutline16 />}
                    tooltip={t('delete')}
                    onClick={() => {
                      removeProvider(provider.id)
                      showToast({ key: 'providerDeleted' })
                    }}
                  />
                </div>
              </div>
              <div className={styles.configMetaRow}>
                <span className={styles.configMetaLabel}>{t('providerBaseUrlLabel')}</span>
                <span className={styles.configMetaValue} title={provider.baseUrl}>
                  {provider.baseUrl}
                </span>
              </div>
              <div className={styles.configMetaRow}>
                <span className={styles.configMetaLabel}>{t('providerApiKeyLabel')}</span>
                <span
                  className={clsx(
                    styles.configMetaValue,
                    !provider.apiKey && styles.configMetaEmpty
                  )}
                >
                  {provider.apiKey ? maskApiKey(provider.apiKey) : t('providerApiKeyEmpty')}
                </span>
              </div>
              <ProviderCapabilities provider={provider} />
            </div>
          ))}
        </div>
      )}
      {draft ? (
        <ProviderDialog
          draft={draft}
          error={error}
          saving={saving}
          onChange={(update) => {
            setError(null)
            setDraft((current) => (current ? { ...current, ...update } : current))
          }}
          onSubmit={() => void submit()}
          onClose={close}
        />
      ) : null}
    </>
  )
}

/** 服务商能力：只展示按 BaseUrl 探测到的语音接口，扩展字段在模型卡片上展示 */
const ProviderCapabilities = ({ provider }: { provider: Provider }) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.configMetaRow, styles.configMetaRowTop)}>
      <span className={styles.configMetaLabel} title={t('providerCapabilitiesHint')}>
        {t('providerCapabilitiesLabel')}
      </span>
      {provider.speech ? (
        <span className={styles.configTags}>
          <span className={styles.configTag} title={t('providerCapabilitySpeechHint')}>
            {t('providerCapabilitySpeech')}
          </span>
        </span>
      ) : (
        <span className={clsx(styles.configMetaValue, styles.configMetaEmpty)}>
          {t('providerCapabilitiesUnsupported')}
        </span>
      )}
    </div>
  )
}

const ProviderDialog = ({
  draft,
  error,
  saving,
  onChange,
  onSubmit,
  onClose,
}: {
  draft: ProviderDraft
  error: TranslationKey | null
  saving: boolean
  onChange: (update: Partial<ProviderDraft>) => void
  onSubmit: () => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const formId = useId()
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
          onSubmit()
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
