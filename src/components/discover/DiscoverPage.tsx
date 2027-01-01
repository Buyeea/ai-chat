import { useEffect, useState } from 'react'
import { openDiscoverApp } from '../../app/appWindow.js'
import { setDiscoverRoute, useDiscoverRoute } from '../../app/discoverState.js'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { discoverContext } from '../../services/topic/context.js'
import {
  DISCOVER_CATEGORIES,
  DISCOVER_CATEGORY_LABEL_KEYS,
  DISCOVER_FEATURES,
  type DiscoverCategory,
  type DiscoverFeature,
} from '../../services/discover/features.js'
import { setFeatureEnabled, useEnabledFeatures } from '../../services/discover/enabled.js'
import { Button } from '../base/Button.js'
import {
  IconChevronLeftOutline20,
  IconChevronRightOutline14,
  IconDatabaseOutline24,
  IconSearchOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import styles from './DiscoverPage.module.css'

type CategoryFilter = 'all' | DiscoverCategory

const FeatureIcon = ({ feature }: { feature: DiscoverFeature }) => {
  return feature.icon === 'database' ? <IconDatabaseOutline24 /> : null
}

/** 类别徽标与 MCP 徽标 */
const FeatureBadges = ({ feature }: { feature: DiscoverFeature }) => {
  const t = useTranslate()
  return (
    <>
      <span className={styles.badge}>{t(DISCOVER_CATEGORY_LABEL_KEYS[feature.category])}</span>
      {feature.mcp ? <span className={styles.badgeOutline}>MCP</span> : null}
    </>
  )
}

const CategoryTabs = ({
  active,
  onChange,
}: {
  active: CategoryFilter
  onChange: (category: CategoryFilter) => void
}) => {
  const t = useTranslate()
  return (
    <div className={styles.tabs} role="tablist">
      {(['all', ...DISCOVER_CATEGORIES] as CategoryFilter[]).map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={active === item}
          className={active === item ? styles.tabActive : styles.tab}
          onClick={() => onChange(item)}
        >
          {item === 'all' ? t('discoverCategoryAll') : t(DISCOVER_CATEGORY_LABEL_KEYS[item])}
        </button>
      ))}
    </div>
  )
}

const SearchInput = ({
  value,
  placeholder,
  onChange,
}: {
  value: string
  placeholder: string
  onChange: (value: string) => void
}) => {
  return (
    <div className={styles.searchWrap}>
      <span className={styles.searchIcon}>
        <IconSearchOutline16 />
      </span>
      <input
        className={styles.searchInput}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

const CategoryChips = ({
  active,
  onChange,
}: {
  active: CategoryFilter
  onChange: (category: CategoryFilter) => void
}) => {
  const t = useTranslate()
  return (
    <div className={styles.chips} role="tablist">
      {(['all', ...DISCOVER_CATEGORIES] as CategoryFilter[]).map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={active === item}
          className={active === item ? styles.chipActive : styles.chip}
          onClick={() => onChange(item)}
        >
          {item === 'all' ? t('discoverCategoryAll') : t(DISCOVER_CATEGORY_LABEL_KEYS[item])}
        </button>
      ))}
    </div>
  )
}

/** 发现页：默认展示“我启用的功能”，“更多”进入“全部功能”，已启用的应用以独立窗口打开 */
export const DiscoverPage = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const enabledIds = useEnabledFeatures((state) => state.enabled)
  const view = useDiscoverRoute((state) => state.route)
  const setView = setDiscoverRoute
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [allCategory, setAllCategory] = useState<CategoryFilter>('all')
  const [selected, setSelected] = useState<DiscoverFeature | null>(null)

  // 离开发现页后恢复默认子视图，下次进入从“我启用的功能”开始
  useEffect(() => () => setDiscoverRoute('enabled'), [])

  const isEnabled = (feature: DiscoverFeature) => enabledIds.includes(feature.id)
  const matchesQuery = (feature: DiscoverFeature, keyword: string) => {
    if (!keyword) {
      return true
    }
    const haystack = [
      t(feature.nameKey),
      t(feature.descriptionKey),
      t(DISCOVER_CATEGORY_LABEL_KEYS[feature.category]),
      feature.mcp ? 'mcp' : '',
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(keyword)
  }
  const keyword = query.trim().toLowerCase()

  const openFeature = (feature: DiscoverFeature) => {
    if (feature.category === 'app' && isEnabled(feature)) {
      setSelected(null)
      openDiscoverApp(feature.id)
      return
    }
    setSelected(feature)
  }

  const openAll = () => {
    setQuery('')
    setAllCategory('all')
    setView('all')
  }

  const backToEnabled = () => {
    setQuery('')
    setView('enabled')
  }

  const toggleFeature = (feature: DiscoverFeature) => {
    const next = !isEnabled(feature)
    setFeatureEnabled(feature.id, next)
    showToast({
      key: next ? 'discoverFeatureEnabled' : 'discoverFeatureDisabled',
      params: { name: t(feature.nameKey) },
    })
  }

  const pageDrag = isMobile ? pageTitleBarDragRegion : undefined

  if (view === 'all') {
    const filtered = DISCOVER_FEATURES.filter(
      (feature) =>
        (allCategory === 'all' || feature.category === allCategory) &&
        matchesQuery(feature, keyword)
    )
    const recommended = keyword ? [] : filtered.filter((feature) => feature.recommended)
    return (
      <div
        className={styles.page}
        data-discover-page="true"
        onContextMenu={(event) =>
          openAddContextMenu(event, () => discoverContext(t('discoverAllTitle')))
        }
      >
        <div className={styles.container}>
          <div className={styles.allHeader} data-tauri-drag-region={pageDrag}>
            <button
              type="button"
              className={styles.backButton}
              aria-label={t('back')}
              title={t('back')}
              onClick={backToEnabled}
            >
              <IconChevronLeftOutline20 />
            </button>
            <div className={styles.allTitle}>{t('discoverAllTitle')}</div>
            <PageWindowControls />
          </div>
          {isMobile ? (
            <>
              <SearchInput
                value={query}
                placeholder={t('discoverSearchAllPlaceholder')}
                onChange={setQuery}
              />
              <CategoryChips active={allCategory} onChange={setAllCategory} />
            </>
          ) : (
            <div className={styles.toolbar}>
              <SearchInput
                value={query}
                placeholder={t('discoverSearchAllPlaceholder')}
                onChange={setQuery}
              />
              <CategoryChips active={allCategory} onChange={setAllCategory} />
            </div>
          )}
          <div className={styles.scrollArea}>
            {recommended.length > 0 ? (
              <section className={styles.section}>
                <div className={styles.sectionTitle}>{t('discoverRecommended')}</div>
                {recommended.map((feature) => (
                  <button
                    key={feature.id}
                    type="button"
                    className={styles.recommendedRow}
                    onClick={() => openFeature(feature)}
                  >
                    <span className={styles.rowIcon}>
                      <FeatureIcon feature={feature} />
                    </span>
                    <span className={styles.rowText}>
                      <span className={styles.rowName}>{t(feature.nameKey)}</span>
                      <span className={styles.rowDesc}>{t(feature.descriptionKey)}</span>
                    </span>
                  </button>
                ))}
              </section>
            ) : null}
            <section className={styles.section}>
              <div className={styles.sectionTitle}>{t('discoverAllTitle')}</div>
              {filtered.length === 0 ? (
                <div className={styles.emptyState}>{t('discoverEmptyAll')}</div>
              ) : (
                filtered.map((feature) => (
                  <button
                    key={feature.id}
                    type="button"
                    className={styles.featureRow}
                    onClick={() => openFeature(feature)}
                  >
                    <span className={styles.rowIcon}>
                      <FeatureIcon feature={feature} />
                    </span>
                    <span className={styles.rowText}>
                      <span className={styles.rowNameLine}>
                        <span className={styles.rowName}>{t(feature.nameKey)}</span>
                        <FeatureBadges feature={feature} />
                      </span>
                      <span className={styles.rowDesc}>{t(feature.descriptionKey)}</span>
                    </span>
                    <span className={styles.rowArrow}>
                      <IconChevronRightOutline14 />
                    </span>
                  </button>
                ))
              )}
            </section>
          </div>
        </div>
      </div>
    )
  }

  const enabledInCategory = DISCOVER_FEATURES.filter(
    (feature) => (category === 'all' || feature.category === category) && isEnabled(feature)
  )
  const searchResults = keyword
    ? DISCOVER_FEATURES.filter((feature) => matchesQuery(feature, keyword))
    : []

  return (
    <div
      className={styles.page}
      data-discover-page="true"
      onContextMenu={(event) =>
        openAddContextMenu(event, () => discoverContext(t('discoverEnabledTitle')))
      }
    >
      <div className={styles.container}>
        <div className={styles.header} data-tauri-drag-region={pageDrag}>
          <div className={styles.title}>{t('discoverEnabledTitle')}</div>
          <div className={styles.headerActions} data-tauri-drag-region="false">
            <button type="button" className={styles.moreButton} onClick={openAll}>
              {t('more')}
            </button>
            <PageWindowControls />
          </div>
        </div>
        {isMobile ? (
          <SearchInput
            value={query}
            placeholder={t('discoverSearchEnabledPlaceholder')}
            onChange={setQuery}
          />
        ) : (
          <div className={styles.toolbar}>
            <SearchInput
              value={query}
              placeholder={t('discoverSearchEnabledPlaceholder')}
              onChange={setQuery}
            />
            {keyword ? null : <CategoryChips active={category} onChange={setCategory} />}
          </div>
        )}
        {keyword ? (
          <div className={styles.scrollArea}>
            {searchResults.length === 0 ? (
              <div className={styles.emptyState}>{t('discoverEmptyAll')}</div>
            ) : (
              searchResults.map((feature) => (
                <button
                  key={feature.id}
                  type="button"
                  className={styles.featureRow}
                  onClick={() => openFeature(feature)}
                >
                  <span className={styles.rowIcon}>
                    <FeatureIcon feature={feature} />
                  </span>
                  <span className={styles.rowText}>
                    <span className={styles.rowNameLine}>
                      <span className={styles.rowName}>{t(feature.nameKey)}</span>
                      <FeatureBadges feature={feature} />
                      {isEnabled(feature) ? (
                        <span className={styles.badgeEnabled}>{t('discoverEnabledBadge')}</span>
                      ) : null}
                    </span>
                    <span className={styles.rowDesc}>{t(feature.descriptionKey)}</span>
                  </span>
                  <span className={styles.rowArrow}>
                    <IconChevronRightOutline14 />
                  </span>
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            {isMobile ? <CategoryTabs active={category} onChange={setCategory} /> : null}
            <div className={styles.gridArea}>
              {enabledInCategory.length === 0 ? (
                <div className={styles.emptyEnabled}>
                  <span>
                    {category === 'all'
                      ? t('discoverEmptyEnabled')
                      : t('discoverEmptyCategory', {
                          category: t(DISCOVER_CATEGORY_LABEL_KEYS[category]),
                        })}
                  </span>
                  <span className={styles.emptyHint}>{t('discoverEmptyEnabledHint')}</span>
                  <Button variant="outlined" size="s" onClick={openAll}>
                    {t('discoverGoAll')}
                  </Button>
                </div>
              ) : (
                <div className={styles.grid}>
                  {enabledInCategory.map((feature) => (
                    <button
                      key={feature.id}
                      type="button"
                      className={styles.gridItem}
                      onClick={() => openFeature(feature)}
                    >
                      <span className={styles.gridIcon}>
                        <FeatureIcon feature={feature} />
                      </span>
                      <span className={styles.gridLabel}>{t(feature.nameKey)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {selected ? (
        <Modal
          title={t(selected.nameKey)}
          onClose={() => setSelected(null)}
          footer={
            <>
              {isEnabled(selected) && selected.category === 'app' ? (
                <Button variant="primary" onClick={() => openFeature(selected)}>
                  {t('discoverOpen')}
                </Button>
              ) : null}
              <Button
                variant={isEnabled(selected) ? 'outlined' : 'primary'}
                onClick={() => toggleFeature(selected)}
              >
                {isEnabled(selected) ? t('discoverDisable') : t('discoverEnable')}
              </Button>
            </>
          }
        >
          <div className={styles.detail}>
            <div className={styles.detailHead}>
              <span className={styles.detailIcon}>
                <FeatureIcon feature={selected} />
              </span>
              <div className={styles.detailBadges}>
                <FeatureBadges feature={selected} />
                {isEnabled(selected) ? (
                  <span className={styles.badgeEnabled}>{t('discoverEnabledBadge')}</span>
                ) : null}
              </div>
            </div>
            <div className={styles.detailDesc}>{t(selected.descriptionKey)}</div>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
