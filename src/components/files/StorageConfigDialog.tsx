import clsx from 'clsx'
import { useId, useState, type ReactNode } from 'react'
import { useTranslate, type TranslationMessage } from '../../i18n/index.js'
import {
  addFileLocation,
  createFileLocationDraft,
  draftToFileLocationInput,
  FILE_LOCATION_KIND_LABEL_KEYS,
  updateFileLocation,
  useFileLocations,
  validateFileLocationInput,
  type FileLocationConfig,
  type FileLocationDraft,
  type RemoteLocationKind,
} from '../../services/files/remoteLocations.js'
import { Button } from '../base/Button.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './StorageConfigDialog.module.css'

/** 表单项容器：标签在上，输入控件在下 */
const Field = ({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) => (
  <label className={clsx(styles.field, className)}>
    <span className={styles.fieldLabel}>{label}</span>
    {children}
  </label>
)

/** 新增或编辑一种远程存储的连接配置：按类型展示各自字段，保存前校验必填项与名称唯一性 */
export const StorageConfigDialog = ({
  kind,
  config,
  onClose,
}: {
  kind: RemoteLocationKind
  config?: FileLocationConfig
  onClose: () => void
}) => {
  const t = useTranslate()
  const formId = useId()
  const locations = useFileLocations((state) => state.locations)
  const [draft, setDraft] = useState<FileLocationDraft>(() => createFileLocationDraft(kind, config))
  const [error, setError] = useState<TranslationMessage | null>(null)

  const update = (patch: Partial<FileLocationDraft>) => {
    setError(null)
    setDraft((current) => ({ ...current, ...patch }))
  }

  const submit = () => {
    const input = draftToFileLocationInput(draft)
    const validation = validateFileLocationInput(input, locations, config?.id)
    if (validation) {
      setError(validation)
      return
    }
    if (config) {
      updateFileLocation(config.id, input)
    } else {
      addFileLocation(input)
    }
    showToast({ key: 'filesStorageSaved' })
    onClose()
  }

  const kindLabel = t(FILE_LOCATION_KIND_LABEL_KEYS[kind])

  return (
    <Modal
      title={
        config
          ? t('filesEditStorageTitle', { kind: kindLabel })
          : t('filesAddStorageTitle', { kind: kindLabel })
      }
      className={styles.dialog}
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
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Field label={t('filesStorageName')}>
          <input
            className={styles.input}
            value={draft.name}
            placeholder={t('filesStorageNamePlaceholder')}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => update({ name: event.target.value })}
          />
        </Field>

        {draft.kind === 's3' ? (
          <>
            <Field label={t('filesStorageEndpoint')}>
              <input
                className={styles.input}
                value={draft.endpoint}
                placeholder={t('filesStorageEndpointPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                onChange={(event) => update({ endpoint: event.target.value })}
              />
            </Field>
            <div className={styles.row}>
              <Field label={t('filesStorageRegion')}>
                <input
                  className={styles.input}
                  value={draft.region}
                  placeholder={t('filesStorageRegionPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update({ region: event.target.value })}
                />
              </Field>
              <Field label={t('filesStorageBucket')}>
                <input
                  className={styles.input}
                  value={draft.bucket}
                  placeholder={t('filesStorageBucketPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update({ bucket: event.target.value })}
                />
              </Field>
            </div>
            <Field label={t('filesStoragePrefix')}>
              <input
                className={styles.input}
                value={draft.prefix}
                placeholder={t('filesStoragePrefixPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ prefix: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageAccessKeyId')}>
              <input
                className={styles.input}
                value={draft.accessKeyId}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ accessKeyId: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageSecretAccessKey')}>
              <input
                className={styles.input}
                type="password"
                value={draft.secretAccessKey}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ secretAccessKey: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageSessionToken')}>
              <input
                className={styles.input}
                type="password"
                value={draft.sessionToken}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ sessionToken: event.target.value })}
              />
            </Field>
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                className={styles.checkboxInput}
                checked={draft.pathStyle}
                onChange={(event) => update({ pathStyle: event.target.checked })}
              />
              <span className={styles.checkboxText}>{t('filesStoragePathStyle')}</span>
            </label>
          </>
        ) : null}

        {draft.kind === 'ssh' ? (
          <>
            <div className={styles.row}>
              <Field label={t('filesStorageHost')}>
                <input
                  className={styles.input}
                  value={draft.host}
                  placeholder={t('filesStorageHostPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update({ host: event.target.value })}
                />
              </Field>
              <Field label={t('filesStoragePort')} className={styles.portField}>
                <input
                  className={styles.input}
                  value={draft.port}
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update({ port: event.target.value })}
                />
              </Field>
            </div>
            <Field label={t('filesStorageUsername')}>
              <input
                className={styles.input}
                value={draft.username}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ username: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageAuthType')}>
              <span className={styles.selectWrap}>
                <select
                  className={styles.select}
                  value={draft.authType}
                  onChange={(event) =>
                    update({
                      authType: event.target.value === 'privateKey' ? 'privateKey' : 'password',
                    })
                  }
                >
                  <option value="password">{t('filesStorageAuthPassword')}</option>
                  <option value="privateKey">{t('filesStorageAuthPrivateKey')}</option>
                </select>
                <IconChevronDownOutline14 />
              </span>
            </Field>
            {draft.authType === 'password' ? (
              <Field label={t('filesStoragePassword')}>
                <input
                  className={styles.input}
                  type="password"
                  value={draft.password}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update({ password: event.target.value })}
                />
              </Field>
            ) : (
              <>
                <Field label={t('filesStoragePrivateKey')}>
                  <textarea
                    className={styles.textarea}
                    value={draft.privateKey}
                    placeholder={t('filesStoragePrivateKeyPlaceholder')}
                    rows={4}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => update({ privateKey: event.target.value })}
                  />
                </Field>
                <Field label={t('filesStoragePassphrase')}>
                  <input
                    className={styles.input}
                    type="password"
                    value={draft.passphrase}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => update({ passphrase: event.target.value })}
                  />
                </Field>
              </>
            )}
            <Field label={t('filesStorageRootPath')}>
              <input
                className={styles.input}
                value={draft.rootPath}
                placeholder={t('filesStorageRootPathPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ rootPath: event.target.value })}
              />
            </Field>
          </>
        ) : null}

        {draft.kind === 'webdav' ? (
          <>
            <Field label={t('filesStorageUrl')}>
              <input
                className={styles.input}
                value={draft.url}
                placeholder={t('filesStorageUrlPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                onChange={(event) => update({ url: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageUsernameOptional')}>
              <input
                className={styles.input}
                value={draft.username}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ username: event.target.value })}
              />
            </Field>
            <Field label={t('filesStoragePasswordOptional')}>
              <input
                className={styles.input}
                type="password"
                value={draft.password}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ password: event.target.value })}
              />
            </Field>
            <Field label={t('filesStorageRootPath')}>
              <input
                className={styles.input}
                value={draft.rootPath}
                placeholder={t('filesStorageRootPathPlaceholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => update({ rootPath: event.target.value })}
              />
            </Field>
          </>
        ) : null}

        {error ? (
          <div className={styles.error} role="alert">
            {t(error.key, error.params)}
          </div>
        ) : null}
      </form>
    </Modal>
  )
}
