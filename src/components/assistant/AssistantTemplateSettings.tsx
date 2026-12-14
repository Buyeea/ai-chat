import clsx from 'clsx'
import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  setAssistantAvatar,
  setAssistantName,
  setSystemPrompt,
  setTtsVoice,
  useSettings,
} from '../../services/settings.js'
import { resizeAvatarImage } from '../../utils/resizeAvatarImage.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { SettingCell } from '../settings/SettingCell.js'
import { useAssistantName } from './assistantName.js'
import styles from '../settings/Settings.module.css'
import pageStyles from './AssistantTemplateSettings.module.css'

/** 智能助理模板：头像、昵称、系统提示词与朗读音色，所有模型共用 */
export const AssistantTemplateSettings = () => (
  <>
    <AssistantAvatarSetting />
    <AssistantNameSetting />
    <SystemPromptSetting />
    <TtsVoiceSetting />
  </>
)

/** 头像：上传本地图片，居中裁成正方形并压缩后保存；可恢复内置星芒头像 */
const AssistantAvatarSetting = () => {
  const t = useTranslate()
  const avatar = useSettings((state) => state.assistantAvatar)
  const name = useAssistantName()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const select = async (file: File | undefined) => {
    if (!file) {
      return
    }
    setBusy(true)
    try {
      setAssistantAvatar(await resizeAvatarImage(file))
    } catch {
      showToast({ key: 'assistantAvatarFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={clsx(styles.cell, pageStyles.avatarCell)}>
      <AssistantAvatar
        src={avatar}
        name={name}
        size="xl"
        actionLabel={t('assistantAvatarChange')}
        onClick={() => {
          if (!busy) {
            inputRef.current?.click()
          }
        }}
      />
      <span className={pageStyles.avatarName}>{name}</span>
      <span className={styles.description}>{t('assistantAvatarHint')}</span>
      {avatar ? (
        <button
          type="button"
          className={styles.configLink}
          onClick={() => setAssistantAvatar(null)}
        >
          {t('assistantAvatarReset')}
        </button>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void select(file)
        }}
      />
    </div>
  )
}

/** 昵称：显示在助理设置页标题、桌面主导航头像下方与移动端首页标题栏 */
const AssistantNameSetting = () => {
  const t = useTranslate()
  const name = useSettings((state) => state.assistantName)
  return (
    <SettingCell
      label={t('assistantNameLabel')}
      description={t('assistantNameHint')}
      status={null}
      action={
        <div className={pageStyles.nameInput}>
          <input
            className={styles.configInput}
            value={name}
            maxLength={20}
            placeholder={t('assistantNamePlaceholder')}
            spellCheck={false}
            onChange={(event) => setAssistantName(event.target.value)}
            onBlur={() => setAssistantName(name.trim())}
          />
        </div>
      }
    />
  )
}

/** 系统提示词：所有模型共用，作为 system 字段发送；留空则不发送 */
const SystemPromptSetting = () => {
  const t = useTranslate()
  const systemPrompt = useSettings((state) => state.systemPrompt)
  return (
    <label className={clsx(styles.cell, styles.systemPromptCell)}>
      <span className={styles.label}>{t('settingsSystemPrompt')}</span>
      <textarea
        className={styles.configTextarea}
        value={systemPrompt}
        placeholder={t('settingsSystemPromptPlaceholder')}
        rows={3}
        spellCheck={false}
        onChange={(event) => setSystemPrompt(event.target.value)}
      />
      <span className={styles.description}>{t('settingsSystemPromptHint')}</span>
    </label>
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}
