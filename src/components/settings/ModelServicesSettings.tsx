import clsx from 'clsx'
import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  getModelApiUrl,
  removeModel,
  removeProvider,
  useSettings,
  type ModelConfig,
  type Provider,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconChevronDownOutline14,
  IconCopyOutline16,
  IconEditOutline16,
  IconPlusOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import {
  createEmptyModelDraft,
  createModelDraft,
  ModelDialog,
  type ModelDraft,
} from './ModelDialog.js'
import {
  EMPTY_PROVIDER_DRAFT,
  maskApiKey,
  ProviderDialog,
  type ProviderDraft,
} from './ProviderDialog.js'
import styles from './Settings.module.css'

type ModelHandlers = {
  providers: Provider[]
  onEdit: (model: ModelConfig) => void
  onCopy: (model: ModelConfig) => void
  onDelete: (model: ModelConfig) => void
}

/**
 * 自定义模型：服务商与其下的模型在同一页按服务商分组展示。
 * 服务商可折叠、增删改复制，组内直接添加模型；未关联服务商的模型单独成组以便重新归属。
 */
export const ModelServicesSettings = () => {
  const t = useTranslate()
  const providers = useSettings((state) => state.providers)
  const models = useSettings((state) => state.models)
  const [providerDraft, setProviderDraft] = useState<ProviderDraft | null>(null)
  const [providerDialogKey, setProviderDialogKey] = useState(0)
  const [modelDraft, setModelDraft] = useState<ModelDraft | null>(null)
  const [modelDialogKey, setModelDialogKey] = useState(0)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const [deletingProvider, setDeletingProvider] = useState<Provider | null>(null)

  const openProvider = (draft: ProviderDraft) => {
    setProviderDraft(draft)
    setProviderDialogKey((key) => key + 1)
  }

  const openModel = (draft: ModelDraft) => {
    setModelDraft(draft)
    setModelDialogKey((key) => key + 1)
  }

  const modelHandlers: ModelHandlers = {
    providers,
    onEdit: (model) => openModel(createModelDraft(model, false)),
    onCopy: (model) => openModel(createModelDraft(model, true)),
    onDelete: (model) => {
      removeModel(model.id)
      showToast({ key: 'modelDeleted' })
    },
  }

  const toggleCollapsed = (id: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })

  /** 服务商下还有模型时先确认：模型保留并归入未关联分组，避免误删配置 */
  const requestDeleteProvider = (provider: Provider) => {
    if (models.some((model) => model.provider === provider.name)) {
      setDeletingProvider(provider)
      return
    }
    removeProvider(provider.id)
    showToast({ key: 'providerDeleted' })
  }

  const confirmDeleteProvider = () => {
    if (!deletingProvider) {
      return
    }
    removeProvider(deletingProvider.id)
    setDeletingProvider(null)
    showToast({ key: 'providerDeleted' })
  }

  const isEmpty = providers.length === 0 && models.length === 0
  const providerNames = new Set(providers.map((provider) => provider.name))
  const orphanModels = models.filter((model) => !providerNames.has(model.provider))
  const deletingCount = deletingProvider
    ? models.filter((model) => model.provider === deletingProvider.name).length
    : 0

  return (
    <>
      <div className={styles.configToolbar}>
        <div className={styles.configDescription}>{t('modelServiceDescription')}</div>
        <div className={styles.configToolbarActions}>
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            onClick={() => openProvider({ ...EMPTY_PROVIDER_DRAFT })}
          >
            <IconPlusOutline16 />
            {t('providerAdd')}
          </Button>
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            onClick={() => openModel(createEmptyModelDraft())}
          >
            <IconPlusOutline16 />
            {t('modelAdd')}
          </Button>
        </div>
      </div>
      {isEmpty ? (
        <div className={styles.configEmpty}>{t('modelServiceEmpty')}</div>
      ) : (
        <div className={styles.configList}>
          {providers.map((provider) => (
            <ProviderGroup
              key={provider.id}
              provider={provider}
              models={models.filter((model) => model.provider === provider.name)}
              collapsed={collapsed.has(provider.id)}
              onToggle={() => toggleCollapsed(provider.id)}
              onEdit={() =>
                openProvider({
                  id: provider.id,
                  copy: false,
                  name: provider.name,
                  baseUrl: provider.baseUrl,
                  apiKey: provider.apiKey,
                })
              }
              onCopy={() =>
                openProvider({
                  id: null,
                  copy: true,
                  name: t('providerCopyName', { name: provider.name }),
                  baseUrl: provider.baseUrl,
                  apiKey: provider.apiKey,
                })
              }
              onDelete={() => requestDeleteProvider(provider)}
              onAddModel={() => openModel({ ...createEmptyModelDraft(), provider: provider.name })}
              modelHandlers={modelHandlers}
            />
          ))}
          {orphanModels.length > 0 ? (
            <OrphanModelGroup models={orphanModels} modelHandlers={modelHandlers} />
          ) : null}
        </div>
      )}
      {providerDraft ? (
        <ProviderDialog
          key={providerDialogKey}
          initial={providerDraft}
          onClose={() => setProviderDraft(null)}
        />
      ) : null}
      {modelDraft ? (
        <ModelDialog
          key={modelDialogKey}
          initial={modelDraft}
          onClose={() => setModelDraft(null)}
        />
      ) : null}
      {deletingProvider ? (
        <Modal
          title={t('providerDeleteTitle')}
          className={styles.configDialog}
          onClose={() => setDeletingProvider(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setDeletingProvider(null)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" size="m" onClick={confirmDeleteProvider}>
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('providerDeleteWithModelsDescription', {
            name: deletingProvider.name,
            count: deletingCount,
          })}
        </Modal>
      ) : null}
    </>
  )
}

/** 一个服务商分组：头部含折叠、名称、模型数量与增删改操作，展开后显示元信息、模型列表与添加模型 */
const ProviderGroup = ({
  provider,
  models,
  collapsed,
  onToggle,
  onEdit,
  onCopy,
  onDelete,
  onAddModel,
  modelHandlers,
}: {
  provider: Provider
  models: ModelConfig[]
  collapsed: boolean
  onToggle: () => void
  onEdit: () => void
  onCopy: () => void
  onDelete: () => void
  onAddModel: () => void
  modelHandlers: ModelHandlers
}) => {
  const t = useTranslate()
  return (
    <div className={styles.configCard}>
      <div className={styles.configCardHeader}>
        <IconButton
          icon={
            <span className={clsx(styles.groupChevron, collapsed && styles.groupChevronCollapsed)}>
              <IconChevronDownOutline14 />
            </span>
          }
          tooltip={collapsed ? t('expandGroup') : t('collapseGroup')}
          onClick={onToggle}
        />
        <div className={styles.configName} title={provider.name}>
          {provider.name}
        </div>
        <span className={styles.groupCount}>
          {models.length > 0
            ? t('modelGroupCount', { count: models.length })
            : t('modelGroupEmpty')}
        </span>
        <div className={styles.configActions}>
          <IconButton icon={<IconEditOutline16 />} tooltip={t('providerEdit')} onClick={onEdit} />
          <IconButton icon={<IconCopyOutline16 />} tooltip={t('copy')} onClick={onCopy} />
          <IconButton icon={<IconTrashOutline16 />} tooltip={t('delete')} onClick={onDelete} />
        </div>
      </div>
      {collapsed ? null : (
        <>
          <div className={styles.configMetaRow}>
            <span className={styles.configMetaLabel}>{t('providerBaseUrlLabel')}</span>
            <span className={styles.configMetaValue} title={provider.baseUrl}>
              {provider.baseUrl}
            </span>
          </div>
          <div className={styles.configMetaRow}>
            <span className={styles.configMetaLabel}>{t('providerApiKeyLabel')}</span>
            <span
              className={clsx(styles.configMetaValue, !provider.apiKey && styles.configMetaEmpty)}
            >
              {provider.apiKey ? maskApiKey(provider.apiKey) : t('providerApiKeyEmpty')}
            </span>
          </div>
          <ProviderCapabilities provider={provider} />
          {models.length > 0 ? (
            <div className={styles.providerModels}>
              {models.map((model) => (
                <ModelRow key={model.id} model={model} {...modelHandlers} />
              ))}
            </div>
          ) : null}
          <Button
            variant="outlined"
            size="m"
            className={styles.providerAddModel}
            onClick={onAddModel}
          >
            <IconPlusOutline16 />
            {t('modelAdd')}
          </Button>
        </>
      )}
    </div>
  )
}

/** 服务商已被删除或改名未同步的模型：单独成组展示，可编辑重新选择服务商或删除 */
const OrphanModelGroup = ({
  models,
  modelHandlers,
}: {
  models: ModelConfig[]
  modelHandlers: ModelHandlers
}) => {
  const t = useTranslate()
  return (
    <div className={styles.configCard}>
      <div className={styles.configCardHeader}>
        <div className={styles.configName}>{t('modelOrphanGroupTitle')}</div>
        <span className={styles.groupCount}>{t('modelGroupCount', { count: models.length })}</span>
      </div>
      <div className={styles.orphanHint}>{t('modelOrphanGroupHint')}</div>
      <div className={styles.providerModels}>
        {models.map((model) => (
          <ModelRow key={model.id} model={model} showProvider {...modelHandlers} />
        ))}
      </div>
    </div>
  )
}

/** 组内一个模型：名称、默认标记与操作，API Url 按所属服务商解析 */
const ModelRow = ({
  model,
  providers,
  showProvider = false,
  onEdit,
  onCopy,
  onDelete,
}: {
  model: ModelConfig
  providers: Provider[]
  showProvider?: boolean
  onEdit: (model: ModelConfig) => void
  onCopy: (model: ModelConfig) => void
  onDelete: (model: ModelConfig) => void
}) => {
  const t = useTranslate()
  const apiUrl =
    getModelApiUrl(
      model,
      providers.find((provider) => provider.name === model.provider)
    ) || t('modelValueEmpty')
  return (
    <div className={styles.modelRow}>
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
            onClick={() => onEdit(model)}
          />
          <IconButton
            icon={<IconCopyOutline16 />}
            tooltip={t('copy')}
            onClick={() => onCopy(model)}
          />
          <IconButton
            icon={<IconTrashOutline16 />}
            tooltip={t('delete')}
            onClick={() => onDelete(model)}
          />
        </div>
      </div>
      {showProvider ? (
        <div className={styles.configMetaRow}>
          <span className={styles.configMetaLabel}>{t('modelProviderLabel')}</span>
          <span className={styles.configMetaValue} title={model.provider}>
            {model.provider}
          </span>
        </div>
      ) : null}
      <div className={styles.configMetaRow}>
        <span className={styles.configMetaLabel}>{t('modelApiUrlLabel')}</span>
        <span className={styles.configMetaValue} title={apiUrl}>
          {apiUrl}
        </span>
      </div>
    </div>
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
