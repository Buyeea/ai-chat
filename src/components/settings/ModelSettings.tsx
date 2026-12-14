import clsx from 'clsx'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  describeApiError,
  fetchProviderModels,
  providerModelUrls,
} from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import {
  addModel,
  getModelApiUrl,
  removeModel,
  updateModel,
  useSettings,
  type ModelCapability,
  type ModelConfig,
  type ModelProtocol,
  type Provider,
} from '../../services/settings.js'
import { isWebUrl } from '../../utils/url.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconCopyOutline16,
  IconEditOutline16,
  IconPlusOutline16,
  IconSearchOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

type ModelDraft = {
  /** null 表示新增 */
  id: string | null
  /** 由复制打开：预填原模型，确定后才新增 */
  copy: boolean
  provider: string
  modelId: string
  apiUrl: string
  /** 请求与流使用的协议：决定请求体、流式分块与扩展字段是否发送 */
  protocol: ModelProtocol
  /** 界面不展示也不编辑，仅保留原存储值，保存时原样写回 */
  capabilities: ModelCapability[]
  /** 该地址不接受 file 图片引用，图片改为内联 base64；发送失败后自动置位 */
  inlineImages: boolean
  /** 界面不展示也不编辑，仅保留原存储值，保存时原样写回 */
  constraints: string
  ttsProvider: string
  /** 生成标题的模型卡片 id；空字符串表示跟随本模型。界面不展示，仅保留原存储值 */
  titleModel: string
  isDefault: boolean
}

const EMPTY_DRAFT: ModelDraft = {
  id: null,
  copy: false,
  provider: '',
  modelId: '',
  apiUrl: '',
  protocol: 'anthropic',
  capabilities: ['text'],
  inlineImages: false,
  constraints: '',
  ttsProvider: '',
  titleModel: '',
  isDefault: false,
}

type ModelListState = {
  status: 'idle' | 'loading' | 'ready' | 'missingKey' | 'error'
  models: string[]
  error?: unknown
}

/** 服务商变化时自动拉取 /models；中断旧请求，避免慢响应覆盖新结果 */
const useProviderModels = (provider: Provider | undefined) => {
  const [state, setState] = useState<ModelListState>({ status: 'idle', models: [] })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!provider) {
      setState({ status: 'idle', models: [] })
      return
    }
    const apiKey = provider.apiKey.trim()
    if (!apiKey) {
      setState({ status: 'missingKey', models: [] })
      return
    }
    const controller = new AbortController()
    setState({ status: 'loading', models: [] })
    void fetchProviderModels(provider.baseUrl, apiKey, controller.signal)
      .then((models) => {
        if (!controller.signal.aborted) {
          setState({ status: 'ready', models })
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: 'error', models: [], error })
        }
      })
    return () => controller.abort()
  }, [provider, attempt])

  return { ...state, refresh: () => setAttempt((value) => value + 1) }
}

/** 模型管理：本地保存的模型配置清单，支持新增、编辑、复制和删除。 */
export const ModelSettings = () => {
  const t = useTranslate()
  const models = useSettings((state) => state.models)
  const providers = useSettings((state) => state.providers)
  const [draft, setDraft] = useState<ModelDraft | null>(null)
  const [error, setError] = useState<TranslationKey | null>(null)

  const openAdd = () => {
    setError(null)
    setDraft({ ...EMPTY_DRAFT, capabilities: [...EMPTY_DRAFT.capabilities] })
  }

  const openEdit = (model: ModelConfig) => {
    setError(null)
    setDraft({ ...model, copy: false, capabilities: [...model.capabilities] })
  }

  /** 复制只预填表单，确定后才新增；复制出的模型不继承默认标记。 */
  const openCopy = (model: ModelConfig) => {
    setError(null)
    setDraft({
      ...model,
      id: null,
      copy: true,
      capabilities: [...model.capabilities],
      isDefault: false,
    })
  }

  const close = () => {
    setDraft(null)
    setError(null)
  }

  /** 保存时保留已学到的扩展与图片支持状态，只在请求地址变化时重新学习 */
  const submit = () => {
    if (!draft) {
      return
    }
    const providerName = draft.provider.trim()
    const modelId = draft.modelId.trim()
    const apiUrl = draft.apiUrl.trim()
    if (!providerName || !modelId) {
      setError('modelRequired')
      return
    }
    // 留空时按服务商 BaseUrl 拼接，填了才校验格式
    if (apiUrl && !isWebUrl(apiUrl)) {
      setError('modelApiUrlInvalid')
      return
    }
    const values = {
      provider: providerName,
      modelId,
      apiUrl,
      protocol: draft.protocol,
      capabilities: draft.capabilities,
      constraints: draft.constraints.trim(),
      ttsProvider: draft.ttsProvider.trim(),
      titleModel: draft.titleModel.trim(),
      isDefault: draft.isDefault,
      inlineImages: draft.inlineImages,
    }
    const provider = providers.find((item) => item.name === providerName)
    const requestUrl = getModelApiUrl(values, provider)
    const previous = draft.id === null ? null : models.find((item) => item.id === draft.id)
    const previousUrl = previous
      ? getModelApiUrl(
          previous,
          providers.find((item) => item.name === previous.provider)
        )
      : ''
    // 扩展与图片支持都由首次请求学习；换了请求地址或协议就重新学习，新的接口可能接受这些字段
    const moved =
      previous != null && (previousUrl !== requestUrl || previous.protocol !== values.protocol)
    const model = {
      ...values,
      extensions: moved ? true : (previous?.extensions ?? true),
      inlineImages: moved ? false : values.inlineImages,
    }
    if (draft.id === null) {
      addModel(model)
    } else {
      updateModel(draft.id, model)
    }
    close()
    showToast({ key: 'modelSaved' })
  }

  return (
    <>
      <div className={styles.configToolbar}>
        <div className={styles.configDescription}>{t('modelDescription')}</div>
        <Button variant="outlined" size="m" className={styles.cellButton} onClick={openAdd}>
          <IconPlusOutline16 />
          {t('modelAdd')}
        </Button>
      </div>
      {models.length === 0 ? (
        <div className={styles.configEmpty}>{t('modelEmpty')}</div>
      ) : (
        <div className={styles.configList}>
          {models.map((model) => (
            <div key={model.id} className={styles.configCard}>
              <div className={styles.configCardHeader}>
                <div className={styles.configName} title={model.modelId}>
                  {model.modelId}
                </div>
                {model.isDefault ? (
                  <span className={styles.configDefaultTag}>{t('modelDefaultBadge')}</span>
                ) : null}
                <div className={styles.configActions}>
                  <IconButton
                    icon={<IconEditOutline16 />}
                    tooltip={t('modelEdit')}
                    onClick={() => openEdit(model)}
                  />
                  <IconButton
                    icon={<IconCopyOutline16 />}
                    tooltip={t('copy')}
                    onClick={() => openCopy(model)}
                  />
                  <IconButton
                    icon={<IconTrashOutline16 />}
                    tooltip={t('delete')}
                    onClick={() => {
                      removeModel(model.id)
                      showToast({ key: 'modelDeleted' })
                    }}
                  />
                </div>
              </div>
              <ModelMetaRow label={t('modelProviderLabel')} value={model.provider} />
              <ModelMetaRow
                label={t('modelApiUrlLabel')}
                value={
                  getModelApiUrl(
                    model,
                    providers.find((item) => item.name === model.provider)
                  ) || t('modelValueEmpty')
                }
              />
            </div>
          ))}
        </div>
      )}
      {draft ? (
        <ModelDialog
          draft={draft}
          providers={providers}
          error={error}
          onChange={(update) => {
            setError(null)
            setDraft((current) => (current ? { ...current, ...update } : current))
          }}
          onSubmit={submit}
          onClose={close}
        />
      ) : null}
    </>
  )
}

const ModelMetaRow = ({ label, value }: { label: string; value: string }) => (
  <div className={styles.configMetaRow}>
    <span className={styles.configMetaLabel}>{label}</span>
    <span className={styles.configMetaValue} title={value}>
      {value}
    </span>
  </div>
)

const ModelDialog = ({
  draft,
  providers,
  error,
  onChange,
  onSubmit,
  onClose,
}: {
  draft: ModelDraft
  providers: Provider[]
  error: TranslationKey | null
  onChange: (update: Partial<ModelDraft>) => void
  onSubmit: () => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const formId = useId()
  const modelMenuId = useId()
  const providerMenuId = useId()
  const [modelsOpen, setModelsOpen] = useState(false)
  const [modelQuery, setModelQuery] = useState('')
  const [activeModelIndex, setActiveModelIndex] = useState(-1)
  const [providersOpen, setProvidersOpen] = useState(false)
  const [providerQuery, setProviderQuery] = useState('')
  const [activeProviderIndex, setActiveProviderIndex] = useState(-1)
  const modelInputRef = useRef<HTMLInputElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const modelListRef = useRef<HTMLDivElement>(null)
  const providerListRef = useRef<HTMLDivElement>(null)
  // Esc 关闭后把焦点还给输入框时，避免 onFocus 立刻重新打开下拉
  const skipFocusOpenRef = useRef(false)
  const providerNames = [...new Set(providers.map((item) => item.name))]
  // 已保存的朗读服务商可能已被删除，仍作为选项展示，避免选择框显示为空
  const ttsProviderNames =
    draft.ttsProvider && !providerNames.includes(draft.ttsProvider)
      ? [...providerNames, draft.ttsProvider]
      : providerNames
  const provider = providers.find((item) => item.name === draft.provider.trim())
  const modelList = useProviderModels(provider)
  const modelListError = modelList.status === 'error' || modelList.status === 'missingKey'
  const errorCondition = modelList.status === 'error' ? classifyApiError(modelList.error) : null
  // file:// 等非 http(s) 页面没有同源服务器，请求不经过代理直连服务商，跨域失败与能否获取列表无关
  const directOnly = window.location.protocol !== 'http:' && window.location.protocol !== 'https:'
  const modelListText =
    modelList.status === 'loading'
      ? t('modelListLoading')
      : modelList.status === 'missingKey'
        ? t('modelListNoApiKey')
        : modelList.status === 'error'
          ? errorCondition === 'unauthorized'
            ? t('apiKeyInvalid')
            : directOnly
              ? t('modelListFileProtocol')
              : t('modelListFailed')
          : modelList.status === 'ready'
            ? modelList.models.length > 0
              ? t('modelListReady', { count: modelList.models.length })
              : t('modelListEmpty')
            : t('modelListNoProvider')

  const keyword = modelQuery.trim().toLowerCase()
  const filteredModels = keyword
    ? modelList.models.filter((modelId) => modelId.toLowerCase().includes(keyword))
    : modelList.models
  // 失败时给出状态码与首个请求地址，便于核对 BaseUrl 是否指向服务商根地址
  const modelListDetail =
    modelList.status === 'error'
      ? describeApiError(modelList.error, providerModelUrls(provider?.baseUrl ?? '')[0])
      : ''

  const closeModels = () => {
    setModelsOpen(false)
    setModelQuery('')
    setActiveModelIndex(-1)
  }

  /** 打开下拉并清空筛选；focusSearch 用于从按钮或方向键进入快速搜索 */
  const openModels = (focusSearch: boolean) => {
    setModelsOpen(true)
    setModelQuery('')
    setActiveModelIndex(-1)
    if (focusSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }

  const selectModel = (modelId: string) => {
    onChange({ modelId })
    closeModels()
  }

  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLDivElement, HTMLDivElement>(
    modelsOpen,
    {
      maxHeight: 240,
      minSpace: 120,
      measureKey: `${modelList.status}:${modelList.models.length}:${filteredModels.length}`,
    }
  )
  // Esc 只关下拉，不让外层弹窗一起关闭；焦点在下拉内时还给输入框
  useDismiss(modelsOpen, [anchorRef, floatingRef], closeModels, {
    captureEscape: true,
    onEscape: () => {
      const returnFocus = document.activeElement !== modelInputRef.current
      closeModels()
      if (returnFocus) {
        skipFocusOpenRef.current = true
        modelInputRef.current?.focus()
      }
    },
  })

  // 键盘移动高亮项时把它滚入可视区域
  useEffect(() => {
    if (activeModelIndex < 0) {
      return
    }
    modelListRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeModelIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeModelIndex])

  /*
   * 服务商候选同样用自绘下拉：原生 datalist 的弹层由浏览器绘制，在带模糊遮罩的弹窗里
   * 位置会偏离输入框且无法修正。输入框仍可自由输入，下拉只做候选。
   */
  const canPickProvider = providerNames.length > 0
  const providerKeyword = providerQuery.trim().toLowerCase()
  const filteredProviders = providerKeyword
    ? providerNames.filter((name) => name.toLowerCase().includes(providerKeyword))
    : providerNames

  const closeProviders = () => {
    setProvidersOpen(false)
    setProviderQuery('')
    setActiveProviderIndex(-1)
  }

  /** 打开时清空筛选，先给出完整候选；输入时再按输入内容筛选 */
  const openProviders = () => {
    if (canPickProvider) {
      setProvidersOpen(true)
      setProviderQuery('')
      setActiveProviderIndex(-1)
    }
  }

  const selectProvider = (name: string) => {
    onChange({ provider: name })
    closeProviders()
  }

  const {
    anchorRef: providerAnchorRef,
    floatingRef: providerFloatingRef,
    position: providerPosition,
  } = useAnchoredPosition<HTMLDivElement, HTMLDivElement>(providersOpen, {
    maxHeight: 240,
    minSpace: 120,
    measureKey: filteredProviders.length,
  })
  // Esc 只关下拉，不让外层弹窗一起关闭
  useDismiss(providersOpen, [providerAnchorRef, providerFloatingRef], closeProviders, {
    captureEscape: true,
  })

  // 键盘移动高亮项时把它滚入可视区域
  useEffect(() => {
    if (activeProviderIndex < 0) {
      return
    }
    providerListRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeProviderIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeProviderIndex])

  return (
    <Modal
      title={
        draft.copy
          ? t('modelCopyTitle')
          : draft.id === null
            ? t('modelAddTitle')
            : t('modelEditTitle')
      }
      className={styles.configDialog}
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" form={formId} size="m">
            {t('confirm')}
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
        {error ? (
          <div className={styles.error} role="alert">
            {t(error)}
          </div>
        ) : null}
        <div className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('modelProviderLabel')}</span>
          <div ref={providerAnchorRef} className={styles.comboBox}>
            <input
              className={styles.comboInput}
              value={draft.provider}
              placeholder={t('modelProviderPlaceholder')}
              aria-label={t('modelProviderLabel')}
              role="combobox"
              aria-expanded={providersOpen}
              aria-controls={providerMenuId}
              aria-autocomplete="list"
              aria-activedescendant={
                activeProviderIndex >= 0
                  ? `${providerMenuId}-option-${activeProviderIndex}`
                  : undefined
              }
              autoFocus
              autoComplete="off"
              spellCheck={false}
              onClick={() => {
                if (!providersOpen) {
                  openProviders()
                }
              }}
              onChange={(event) => {
                const value = event.target.value
                onChange({ provider: value })
                // 输入即筛选候选，与模型 ID 输入框的做法一致
                setProvidersOpen(canPickProvider)
                setProviderQuery(value)
                setActiveProviderIndex(-1)
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  if (providersOpen) {
                    setActiveProviderIndex((index) =>
                      Math.min(index + 1, filteredProviders.length - 1)
                    )
                  } else {
                    openProviders()
                  }
                } else if (event.key === 'ArrowUp' && providersOpen) {
                  event.preventDefault()
                  setActiveProviderIndex((index) =>
                    index <= 0 ? filteredProviders.length - 1 : index - 1
                  )
                } else if (event.key === 'Enter' && providersOpen) {
                  // 回车选中高亮项（没有高亮时取第一个），不提交外层表单
                  event.preventDefault()
                  const target = filteredProviders[activeProviderIndex] ?? filteredProviders[0]
                  if (target) {
                    selectProvider(target)
                  } else {
                    closeProviders()
                  }
                }
              }}
            />
            {canPickProvider ? (
              <IconButton
                icon={<IconChevronDownOutline14 />}
                tooltip={t('modelProviderSelect')}
                onClick={() => (providersOpen ? closeProviders() : openProviders())}
              />
            ) : null}
          </div>
        </div>
        <div className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('modelIdLabel')}</span>
          <div ref={anchorRef} className={styles.comboBox}>
            <input
              ref={modelInputRef}
              className={styles.comboInput}
              value={draft.modelId}
              placeholder={t('modelIdPlaceholder')}
              aria-label={t('modelIdLabel')}
              role="combobox"
              aria-expanded={modelsOpen}
              aria-controls={modelMenuId}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                const value = event.target.value
                onChange({ modelId: value })
                // 输入即筛选，与下拉框内的搜索框共用同一份关键字
                setModelQuery(value)
                setActiveModelIndex(-1)
                setModelsOpen(true)
              }}
              onFocus={() => {
                if (skipFocusOpenRef.current) {
                  skipFocusOpenRef.current = false
                  return
                }
                if (!modelsOpen) {
                  openModels(false)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  if (modelsOpen) {
                    searchInputRef.current?.focus()
                  } else {
                    openModels(true)
                  }
                }
              }}
            />
            <IconButton
              icon={<IconChevronDownOutline14 />}
              tooltip={t('modelListSelect')}
              onClick={() => {
                if (modelsOpen) {
                  closeModels()
                } else {
                  openModels(true)
                }
              }}
            />
          </div>
          <div className={styles.comboStatusRow}>
            <span className={clsx(styles.comboStatus, modelListError && styles.comboStatusError)}>
              {modelListText}
              {modelListDetail ? (
                <span className={styles.comboStatusDetail}>
                  {t('modelListErrorDetail', { detail: modelListDetail })}
                </span>
              ) : null}
            </span>
            {provider && modelList.status !== 'loading' ? (
              <button type="button" className={styles.configLink} onClick={modelList.refresh}>
                {t('modelListRefresh')}
              </button>
            ) : null}
          </div>
        </div>
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('modelProtocolLabel')}</span>
          <span className={styles.configSelectWrap}>
            <select
              className={styles.configSelect}
              value={draft.protocol}
              onChange={(event) =>
                onChange({ protocol: event.target.value === 'openai' ? 'openai' : 'anthropic' })
              }
            >
              <option value="anthropic">{t('modelProtocolAnthropic')}</option>
              <option value="openai">{t('modelProtocolOpenai')}</option>
            </select>
            <IconChevronDownOutline14 />
          </span>
          <span className={styles.configCheckboxHint}>{t('modelProtocolHint')}</span>
        </label>
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('modelApiUrlLabel')}</span>
          <input
            className={styles.configInput}
            value={draft.apiUrl}
            placeholder={t('modelApiUrlPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            onChange={(event) => onChange({ apiUrl: event.target.value })}
          />
          <span className={styles.configCheckboxHint}>{t('modelApiUrlHint')}</span>
        </label>
        <label className={styles.configCheckbox}>
          <input
            type="checkbox"
            className={styles.configCheckboxInput}
            checked={draft.isDefault}
            onChange={(event) => onChange({ isDefault: event.target.checked })}
          />
          <span className={styles.configCheckboxText}>
            <span>{t('modelDefaultLabel')}</span>
            <span className={styles.configCheckboxHint}>{t('modelDefaultHint')}</span>
          </span>
        </label>
        <label className={styles.configField}>
          <span className={styles.configFieldLabel}>{t('modelTtsProviderLabel')}</span>
          <span className={styles.configSelectWrap}>
            <select
              className={styles.configSelect}
              value={draft.ttsProvider}
              onChange={(event) => onChange({ ttsProvider: event.target.value })}
            >
              <option value="">{t('modelTtsProviderFollow')}</option>
              {ttsProviderNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <IconChevronDownOutline14 />
          </span>
          <span className={styles.configCheckboxHint}>{t('modelTtsProviderHint')}</span>
        </label>
      </form>
      {modelsOpen
        ? createPortal(
            <div ref={floatingRef} className={styles.comboMenu} style={position ?? undefined}>
              {modelList.models.length > 0 ? (
                <>
                  <div className={styles.comboSearch}>
                    <IconSearchOutline16 />
                    <input
                      ref={searchInputRef}
                      className={styles.comboSearchInput}
                      value={modelQuery}
                      placeholder={t('modelListSearchPlaceholder')}
                      aria-label={t('modelListSearchPlaceholder')}
                      aria-controls={modelMenuId}
                      aria-activedescendant={
                        activeModelIndex >= 0
                          ? `${modelMenuId}-option-${activeModelIndex}`
                          : undefined
                      }
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => {
                        setModelQuery(event.target.value)
                        setActiveModelIndex(-1)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowDown') {
                          event.preventDefault()
                          setActiveModelIndex((index) =>
                            Math.min(index + 1, filteredModels.length - 1)
                          )
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault()
                          setActiveModelIndex((index) =>
                            index <= 0 ? filteredModels.length - 1 : index - 1
                          )
                        } else if (event.key === 'Enter') {
                          // 回车选中高亮项（没有高亮时取第一个），不提交外层表单
                          event.preventDefault()
                          const target = filteredModels[activeModelIndex] ?? filteredModels[0]
                          if (target) {
                            selectModel(target)
                          }
                        }
                      }}
                    />
                  </div>
                  <div
                    ref={modelListRef}
                    id={modelMenuId}
                    className={styles.comboList}
                    role="listbox"
                    aria-label={t('modelListSelect')}
                  >
                    {filteredModels.map((modelId, index) => (
                      <div
                        key={modelId}
                        id={`${modelMenuId}-option-${index}`}
                        data-index={index}
                        role="option"
                        aria-selected={draft.modelId === modelId}
                        className={clsx(
                          styles.comboOption,
                          index === activeModelIndex && styles.comboOptionActive
                        )}
                        onMouseEnter={() => setActiveModelIndex(index)}
                        onClick={() => selectModel(modelId)}
                      >
                        <span className={styles.comboOptionText}>{modelId}</span>
                        {draft.modelId === modelId ? <IconCheckOutline16 /> : null}
                      </div>
                    ))}
                  </div>
                  {filteredModels.length === 0 ? (
                    <div className={styles.comboHint}>{t('modelListNoMatch')}</div>
                  ) : null}
                </>
              ) : (
                <div className={clsx(styles.comboHint, modelListError && styles.comboHintError)}>
                  {modelListText}
                </div>
              )}
            </div>,
            document.body
          )
        : null}
      {providersOpen
        ? createPortal(
            <div
              ref={providerFloatingRef}
              className={styles.comboMenu}
              style={providerPosition ?? undefined}
            >
              {filteredProviders.length > 0 ? (
                <div
                  ref={providerListRef}
                  id={providerMenuId}
                  className={styles.comboList}
                  role="listbox"
                  aria-label={t('modelProviderSelect')}
                >
                  {filteredProviders.map((name, index) => (
                    <div
                      key={name}
                      id={`${providerMenuId}-option-${index}`}
                      data-index={index}
                      role="option"
                      aria-selected={draft.provider.trim() === name}
                      className={clsx(
                        styles.comboOption,
                        index === activeProviderIndex && styles.comboOptionActive
                      )}
                      onMouseEnter={() => setActiveProviderIndex(index)}
                      onClick={() => selectProvider(name)}
                    >
                      <span className={styles.comboOptionText}>{name}</span>
                      {draft.provider.trim() === name ? <IconCheckOutline16 /> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.comboHint}>{t('modelProviderNoMatch')}</div>
              )}
            </div>,
            document.body
          )
        : null}
    </Modal>
  )
}
