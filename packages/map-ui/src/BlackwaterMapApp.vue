<template>
  <div class="zzz-app" :class="{ 'is-mobile': isMobile, 'is-sidepanel': isSidePanelEmbed }" @click="closeGlobalDropdown">
    <!-- 3D Architectural Diorama / 2D Fallback Stage (All zone labels & tactical/resource icons are native 3D WebGL sprites!) -->
    <div ref="stageRef" class="zzz-stage" role="application" aria-label="黑水基地三层 3D 战术沙盘地图"></div>

    <!-- Brief Kinetic Floor Transition Toast -->
    <transition name="zzz-toast">
      <div v-if="floorToast" class="zzz-floor-toast" aria-live="polite">
        <span class="toast-code">{{ floorToast.code }}</span>
        <span class="toast-name">{{ floorToast.name }}</span>
        <span class="toast-en">{{ floorToast.en }}</span>
      </div>
    </transition>

    <!-- Route Playback Dwell Callout Banner (Pops up 1.5s at Stops & Elevators) -->
    <transition name="zzz-toast">
      <div v-if="savedRouteBanner" class="route-play-banner" :class="`banner-${savedRouteBanner.kind}`" aria-live="polite">
        <span class="rpb-tag">{{ savedRouteBanner.tag }}</span>
        <div class="rpb-copy">
          <strong>{{ savedRouteBanner.title }}</strong>
          <small v-if="savedRouteBanner.sub">{{ savedRouteBanner.sub }}</small>
        </div>
      </div>
    </transition>

    <!-- TOP HUD BAR (In Pure Mode, only the top-right Settings button remains) -->
    <header class="zzz-topbar">
      <!-- Left: Clean ZZZ Map Logo + Title -->
      <div v-if="!isPureMiniView && !isSidePanelEmbed" class="zzz-brand-group">
        <img class="brand-logo" :src="'./favicon.svg'" alt="" aria-hidden="true" draggable="false" />
        <div class="brand-titles">
          <h1 class="map-title">黑水基地</h1>
        </div>
      </div>

      <!-- Right: Authentic ZZZ Gray-Bezel / Deep-Black Core Capsule Buttons -->
      <div class="zzz-top-actions">
        <button
          v-if="!isPureMiniView && isLocalLiveHost && !isSidePanelEmbed"
          class="zzz-pill live-pill"
          :class="{ active: liveOpen, 'is-tracking': liveConnected && poseState?.status === 'tracking' }"
          @click="togglePanel('live')"
          title="本地实时小地图视觉定位（纯外部只读）"
        >
          <span class="pill-badge" :class="liveBadgeClass">
            <span class="live-dot-core"></span>
          </span>
          <span class="pill-text">{{ livePillLabel }}</span>
        </button>
        <button
          v-if="!isPureMiniView && !isSidePanelEmbed"
          class="zzz-pill"
          :class="{ active: routeOpen }"
          @click="togglePanel('route')"
          title="已核验 3D 路线规划"
        >
          <span class="pill-badge badge-gold">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round">
              <circle cx="6" cy="18" r="2.2" fill="currentColor" />
              <circle cx="18" cy="6" r="2.2" fill="currentColor" />
              <path d="M8 16c2.5-2.5 5.5-5.5 8-8" />
            </svg>
          </span>
          <span class="pill-text">路线</span>
        </button>
        <button
          v-if="!isPureMiniView"
          class="zzz-pill"
          :class="{ active: legendOpen }"
          @click="togglePanel('legend')"
          title="图例与点位筛选"
        >
          <span class="pill-badge badge-cyan">
            <!-- Exact ZZZ cyan flag badge from 图例 button -->
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M7.5 4.5a1.5 1.5 0 0 1 2.2-1.3l9.2 5a1.5 1.5 0 0 1 0 2.6l-7.9 4.3V19.5a1.5 1.5 0 0 1-3 0V4.5Z" />
            </svg>
          </span>
          <span class="pill-text is-italic">图例</span>
        </button>
        <button
          v-if="!isPureMiniView && !isSidePanelEmbed"
          class="zzz-icon-pill dl-icon-btn"
          :class="{ active: downloadsOpen }"
          @click="togglePanel('downloads')"
          :title="isLocalLiveHost ? '检查更新与下载扩展' : '下载桌面端与浏览器扩展'"
          aria-label="下载"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 4v11" />
            <path d="m7.5 11.5 4.5 4.5 4.5-4.5" />
            <path d="M5 19h14" />
          </svg>
          <span v-if="isLocalLiveHost && hasNewDesktopExeVersion" class="dl-update-dot" aria-hidden="true"></span>
        </button>
        <button
          class="zzz-icon-pill"
          :class="{ active: settingsOpen }"
          @click="togglePanel('settings')"
          title="显示设置与开发者模式"
          aria-label="设置"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
            <circle cx="12" cy="12" r="3.2" />
            <path
              d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
            />
          </svg>
        </button>
        <a
          v-if="!isPureMiniView && !isLocalLiveHost && !isSidePanelEmbed"
          class="zzz-icon-pill"
          href="https://github.com/YYsuni/zzz-blackwater-map"
          target="_blank"
          rel="noopener noreferrer"
          title="GitHub 开源仓库"
          aria-label="GitHub 开源仓库"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
            />
          </svg>
        </a>
      </div>
    </header>

    <!-- RIGHT COLLAPSIBLE DYNAMIC DETAIL PANEL (Authentic ZZZ Hardware Card Architecture) -->
    <transition name="zzz-slide-right">
      <aside
        v-if="detailCard && !isPureMiniView"
        class="zzz-detail-drawer"
        :class="{ collapsed: detailCollapsed }"
      >
        <button
          v-if="!isMobile"
          class="drawer-collapse-tab"
          @click="detailCollapsed = !detailCollapsed"
          :title="detailCollapsed ? '展开详情面板' : '收起详情面板'"
          :aria-label="detailCollapsed ? '展开详情面板' : '收起详情面板'"
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" :class="{ flipped: detailCollapsed }">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </button>

        <div class="zzz-card-shell">
          <!-- Top Chassis Header: Exact Same 3D Game Icon + Bold Title + Centered Crimson X -->
          <div class="card-header">
            <div class="card-title-wrap">
              <img :src="iconUrl(detailCard.iconKey)" :alt="detailCard.badge" class="card-type-img" />
              <h2 class="card-head-title">{{ detailCard.title }}</h2>
            </div>
            <button class="zzz-red-x" @click="clearSelection" aria-label="关闭详情" title="关闭">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
                <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
              </svg>
            </button>
          </div>

          <!-- Inner Recessed Dark Display Chassis -->
          <div class="card-screen">
            <!-- Real In-Game Model Preview Showcase -->
            <div v-if="detailCard.previewImg" class="card-preview-box">
              <img :src="detailCard.previewImg" :alt="detailCard.title" class="card-preview-img" />
              <div class="card-preview-vignette" aria-hidden="true"></div>
            </div>

            <!-- Dark Matte Info Canvas with Subtle Watermark -->
            <div class="card-body">
              <div class="card-watermark" aria-hidden="true">DARKWATER</div>

              <p v-if="detailCard.compactHint" class="card-desc card-desc-hint">
                <svg class="hint-warn-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <circle cx="8" cy="8" r="6.8" stroke="currentColor" stroke-width="1.5" />
                  <path d="M8 4.6v4.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                  <circle cx="8" cy="11.4" r="0.95" fill="currentColor" />
                </svg>
                <span>{{ detailCard.compactHint }}</span>
              </p>
              <p v-else class="card-desc">
                <span v-if="detailCard.note">{{ detailCard.note }}</span>
                <span v-else>
                  黑水基地 <b class="hl-amber">{{ detailCard.floor }}F {{ sublayerDisplayName(detailCard.sublayerId) }}</b> 区域战术点位。
                </span>
              </p>

              <!-- Elevator / Link endpoint quick jumps -->
              <div v-if="detailCard.link" class="card-action-stack">
                <button class="card-mini-btn" @click="jumpToLinkEndpoint(detailCard.link.from)">
                  定位入口 · {{ detailCard.link.from.floor }}F {{ sublayerDisplayName(detailCard.link.from.sublayerId) }}
                </button>
                <button class="card-mini-btn" @click="jumpToLinkEndpoint(detailCard.link.to)">
                  定位出口 · {{ detailCard.link.to.floor }}F {{ sublayerDisplayName(detailCard.link.to.sublayerId) }}
                </button>
              </div>

              <!-- Manual Camera Focus & Copy ID Controls -->
              <div class="card-mini-grid">
                <button class="card-mini-btn" @click="focusCurrentDetail">聚焦镜头</button>
                <button class="card-mini-btn" @click="copyDetailId">
                  {{ copiedDetailId ? '✓ 已复制 ID' : '复制 ID' }}
                </button>
              </div>

              <!-- Developer-Only Technical Readout -->
              <div v-if="devMode" class="dev-coord-card">
                <div class="dev-card-title">DEV · 技术定位元数据</div>
                <div><span>版本</span><code>{{ activeVersion }}</code></div>
                <div><span>ID</span><code>{{ detailCard.id }}</code></div>
                <div v-if="detailCard.surfaceId"><span>承载面</span><code>{{ detailCard.surfaceId }}</code></div>
                <div>
                  <span>原始坐标</span>
                  <code>({{ detailCard.pos.x.toFixed(2) }}, {{ detailCard.pos.y.toFixed(2) }}, {{ detailCard.pos.z.toFixed(2) }})</code>
                </div>
                <div><span>来源</span><code>{{ detailCard.source }} · {{ detailCard.verification }}</code></div>
              </div>
            </div>
          </div>

          <!-- Bottom Primary Action Dock -->
          <div v-if="detailCard.trackableId" class="card-footer">
            <button
              class="zzz-btn card-primary-pill"
              :class="{ accent: localCheckedIds.has(detailCard.trackableId) }"
              @click="toggleLocalChecked(detailCard.trackableId)"
            >
              {{ localCheckedIds.has(detailCard.trackableId) ? '✓ 已标记完成（取消）' : '标记本局已完成' }}
            </button>
          </div>

          <!-- Hardware Bottom Screw Rivets + Embossed MAPSYSTEM Plaque -->
          <div class="card-screw-bar" aria-hidden="true">
            <span class="screw-rivet"></span>
            <span class="mapsystem-plaque">MAPSYSTEM</span>
            <span class="screw-rivet"></span>
          </div>
        </div>
      </aside>
    </transition>

    <!-- LEGEND & FILTER POPOVER -->
    <transition name="zzz-pop">
      <section v-if="legendOpen" class="zzz-popover zzz-legend-shell legend-popover" @click.stop>
        <div class="legend-top-bar">
          <span>图例</span>
          <button class="panel-close-btn" @click="legendOpen = false" aria-label="关闭图例" title="关闭">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 4 12 12M12 4 4 12" />
            </svg>
          </button>
        </div>

        <div class="legend-tray">
          <div class="seg-track four">
            <button class="seg-item" :class="{ active: activeMarkerPreset === 'none' }" @click="applyMarkerPreset('none')">
              无
            </button>
            <button class="seg-item" :class="{ active: activeMarkerPreset === 'clean' }" @click="applyMarkerPreset('clean')">
              清爽
            </button>
            <button class="seg-item" :class="{ active: activeMarkerPreset === 'tactical' }" @click="applyMarkerPreset('tactical')">
              战术
            </button>
            <button class="seg-item" :class="{ active: activeMarkerPreset === 'loot' }" @click="applyMarkerPreset('loot')">
              全物资
            </button>
          </div>

          <div class="pop-sec">
            <div class="pop-sec-head">
              <span>战术点位</span>
              <button class="text-action" @click="toggleAllTactical">全选/隐藏</button>
            </div>
            <div class="legend-flat-grid">
              <button
                v-for="f in tacticalFilterList"
                :key="f.key"
                class="legend-flat-item"
                :class="{ off: !tacticalFilters[f.key] }"
                @click="toggleTacticalFilter(f.key)"
              >
                <img :src="iconUrl(f.iconKey)" :alt="f.label" class="leg-ico" />
                <span class="leg-name">{{ f.label }}</span>
                <span class="leg-cnt">{{ tacticalCounts[f.key] ?? 0 }}</span>
              </button>
            </div>
          </div>

          <div class="pop-sec sec-divider">
            <div class="pop-sec-head">
              <span>物资点位</span>
              <button class="text-action" @click="toggleAllLoot">{{ anyLootVisible ? '隐藏' : '显示' }}</button>
            </div>
            <div class="legend-flat-grid">
              <button
                v-for="(lt, idx) in lootTypeDefs"
                :key="lt.key"
                class="legend-flat-item"
                :class="{ off: !lootFilters[idx] }"
                @click="toggleLootFilter(idx)"
              >
                <img :src="iconUrl(lt.iconKey)" :alt="lt.name" class="leg-ico" />
                <span class="leg-name">{{ lt.name }}</span>
                <span class="leg-cnt">{{ lootCounts[idx] ?? 0 }}</span>
              </button>
            </div>
          </div>

          <div class="pop-sec sec-divider">
            <div class="pop-sec-head"><span>场景显示</span></div>
            <div class="scene-chip-row">
              <button class="scene-chip" :class="{ on: viewOpts.showZoneLabels }" @click="toggleViewOpt('showZoneLabels')">
                <i class="sw-dot" style="background: #e4ec00"></i>地区文字
              </button>
              <button class="scene-chip" :class="{ on: viewOpts.showRedRooms }" @click="toggleViewOpt('showRedRooms')">
                <i class="sw-dot" style="background: #ad3d40"></i>门禁红房
              </button>
              <button class="scene-chip" :class="{ on: viewOpts.showGateLights }" @click="toggleViewOpt('showGateLights')">
                <i class="sw-dot" style="background: #35e8ee"></i>闸口灯
              </button>
              <button class="scene-chip" :class="{ on: viewOpts.showLinks }" @click="toggleViewOpt('showLinks')">
                <i class="sw-dot" style="background: #f4f5f8"></i>电梯连线
              </button>
              <button class="scene-chip" :class="{ on: showElevatorPins }" @click="toggleElevatorPins">
                <img :src="iconUrl('elevator')" alt="电梯" class="mini-inline-ico" />电梯图标
              </button>
              <button class="scene-chip" :class="{ on: viewOpts.showUnverifiedArcs }" @click="toggleViewOpt('showUnverifiedArcs')">
                <i class="sw-dot" style="background: #6c7078"></i>2F 隧道
              </button>
            </div>
          </div>
        </div>
      </section>
    </transition>

    <!-- ONE-TIME DESKTOP READ-ONLY DISCLAIMER MODAL (Authentic ZZZ Guide Dialog Style) -->
    <transition name="zzz-modal">
      <div v-if="showDesktopDisclaimer" class="disclaimer-backdrop" @click.stop>
        <section class="zzz-guide-modal disclaimer-modal" role="dialog" aria-modal="true" aria-label="使用说明">
          <div class="guide-header">
            <span class="guide-title">使用说明</span>
            <button class="guide-close-pill" @click="acknowledgeDisclaimer" aria-label="关闭" title="关闭">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
                <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
              </svg>
            </button>
          </div>

          <div class="guide-shell">
            <div class="guide-screen">
              <div class="guide-left">
                <div class="guide-sub-pill">本地实时视觉定位</div>
                <p class="guide-copy">
                  本工具采用<span class="guide-hl">纯外部视觉只读</span>方案，仅在内存中裁剪右上角小地图区域进行位置匹配；<span class="guide-hl">不读写游戏内存、不注入进程、不模拟操作</span>，且不会采集右下角 UID。
                </p>
                <p class="guide-copy">
                  请将《绝区零》画面设为<span class="guide-hl">无边框全屏</span>或<span class="guide-hl">窗口模式</span>，窗口大小可自由拖拽调整。
                </p>
              </div>

              <div class="guide-right-card" aria-hidden="true">
                <div class="guide-preview-frame">
                  <svg viewBox="0 0 180 106" class="guide-roi-svg">
                    <rect x="4" y="4" width="172" height="98" rx="6" fill="#14161a" stroke="#454954" stroke-width="1.5" />
                    <rect x="12" y="12" width="156" height="82" rx="4" fill="#1d2027" />
                    <circle cx="136" cy="36" r="18" fill="#121418" stroke="#d8df00" stroke-width="2" />
                    <path d="M126 36h18v10h-10v-5h-8z" fill="#3a3f4a" stroke="#9aa3b2" stroke-width="1.2" />
                    <polygon points="136,28 142,40 136,37 130,40" fill="#ffb81c" />
                    <rect x="112" y="14" width="48" height="44" rx="4" fill="none" stroke="#ff8c1a" stroke-width="1.6" stroke-dasharray="4 3" />
                    <text x="136" y="70" fill="#ff9e1b" font-size="8.5" font-weight="800" text-anchor="middle">仅采集右上角 ROI</text>
                    <rect x="134" y="83" width="28" height="6" rx="2" fill="#2c3038" />
                    <line x1="132" y1="81" x2="164" y2="91" stroke="#eb3b1d" stroke-width="1.6" />
                  </svg>
                </div>
                <div class="guide-card-foot">BLACKWATER HANDBOOK</div>
              </div>
            </div>

            <div class="guide-footer">
              <div class="guide-btn-dock">
                <button class="guide-ok-btn" @click="acknowledgeDisclaimer">我知道了</button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </transition>

    <!-- SAVE RECORDED ROUTE MODAL (Prompted on Run Finish or Single-Pass Video EOF) -->
    <transition name="zzz-modal">
      <div v-if="saveRouteModalOpen && draftRoute" class="disclaimer-backdrop" @click.stop>
        <section class="zzz-guide-modal save-route-modal" role="dialog" aria-modal="true" aria-label="保存跑图路线">
          <div class="guide-topbar">
            <span class="guide-title">保存本局路线</span>
            <button class="guide-close-pill" @click="dismissSaveRouteModal" aria-label="取消" title="暂不保存">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
                <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
              </svg>
            </button>
          </div>
          <div class="save-route-body">
            <p class="save-route-lead">
              本局记录已结束，已完成轨迹去噪、走廊补齐与战斗/停留点归并。是否保存这段路线？
            </p>
            <div class="save-route-chips">
              <span>楼层：{{ (draftRoute.stats.floors || []).map((f) => `${f}F`).join(' / ') || '1F' }}</span>
              <span>时长：{{ formatDurationSec(draftRoute.stats.durationSec) }}</span>
              <span>电梯/升降：{{ draftRoute.stats.transitionCount }} 次</span>
              <span>战斗/停留归并：{{ draftRoute.stats.stopCount }} 处</span>
            </div>
            <label class="save-field">
              <span>路线标题</span>
              <input v-model="saveRouteTitle" type="text" maxlength="64" placeholder="例如：黑水基地固定路线（萌新速通）" />
            </label>
            <div class="save-route-actions">
              <button class="zzz-btn" @click="dismissSaveRouteModal">暂不保存</button>
              <button class="zzz-btn primary" :disabled="savingRoute" @click="confirmSaveRoute">
                {{ savingRoute ? '保存中...' : '保存并查看路线' }}
              </button>
            </div>
          </div>
        </section>
      </div>
    </transition>

    <!-- LIVE REAL-TIME VISION LOCALIZATION POPOVER (Localhost 127.0.0.1 Only) -->
    <transition name="zzz-pop">
      <section v-if="isLocalLiveHost && liveOpen" class="zzz-popover zzz-legend-shell live-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>实时定位</span>
          <button class="panel-close-btn" @click="liveOpen = false" aria-label="关闭实时定位" title="关闭">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 4 12 12M12 4 4 12" />
            </svg>
          </button>
        </div>

        <div class="legend-tray live-tray">
          <div class="live-summary">
            <div class="live-summary-row">
              <span class="live-status-dot" :class="liveCardTone"></span>
              <strong>{{ liveHeadline }}</strong>
              <code v-if="liveConnected && devMode">{{ liveStatus.latencyMs.toFixed(0) }}ms · {{ liveStatus.effectiveFps.toFixed(0) }}fps</code>
              <code v-else-if="!liveConnected">离线</code>
            </div>
            <div class="live-summary-sub">
              <template v-if="!liveConnected">本地定位服务未连接</template>
              <template v-else-if="poseState?.status === 'tracking' && poseState.currentPose">
                {{ poseState.currentPose.floor }}F {{ sublayerDisplayName(poseState.currentPose.sublayerId) }}<template v-if="devMode"> · 置信度 {{ (poseState.confidence * 100).toFixed(0) }}%</template>
              </template>
              <template v-else-if="liveStatus.captureState !== 'ok'">
                {{ liveStatus.captureMessage }}
              </template>
              <template v-else-if="devMode && liveStatus.windowTitle">
                {{ liveStatus.windowTitle }} · {{ liveStatus.clientWidth }}×{{ liveStatus.clientHeight }}
              </template>
            </div>
          </div>

          <div
            class="ui-btn-row"
            :class="{ 'single-btn': !liveConnected || (liveStatus.locateOnly && !devMode) }"
          >
            <template v-if="liveConnected">
              <template v-if="liveStatus.locateOnly">
                <button class="ui-btn ui-btn-danger" @click="stopLiveLocate">
                  <svg class="btn-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <rect x="3.5" y="3.5" width="9" height="9" rx="1.8" />
                  </svg>
                  <span>停止定位</span>
                </button>
                <button v-if="devMode" class="ui-btn" @click="sendLiveControl('relocalize')">重新定位</button>
              </template>
              <template v-else-if="liveStatus.runActive">
                <button class="ui-btn ui-btn-danger" @click="finishLiveRun">
                  <svg class="btn-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <rect x="3.5" y="3.5" width="9" height="9" rx="1.8" />
                  </svg>
                  <span>结束并结算</span>
                </button>
                <button
                  class="ui-btn"
                  @click="sendLiveControl(liveStatus.running ? 'pause' : 'start')"
                >
                  {{ liveStatus.running ? '暂停' : '继续' }}
                </button>
              </template>
              <template v-else>
                <button class="ui-btn ui-btn-accent" @click="startLiveLocate">
                  <svg class="btn-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">
                    <circle cx="8" cy="8" r="4.5" />
                    <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" />
                    <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
                  </svg>
                  <span>实时定位</span>
                </button>
                <button class="ui-btn" @click="startLiveRun">
                  <svg class="btn-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <circle cx="8" cy="8" r="5.5" />
                    <circle cx="8" cy="8" r="2.6" fill="#ff4757" stroke="none" />
                  </svg>
                  <span>开始记录</span>
                </button>
              </template>
            </template>
            <template v-else>
              <button class="ui-btn ui-btn-accent" @click="connectLiveWs(true)">重新连接</button>
            </template>
          </div>

          <div v-if="liveConnected && liveStatus.locateOnly && devMode" class="ui-btn-row single-btn">
            <button class="ui-btn" @click="sendLiveControl('recalibrate')">重新标定</button>
          </div>

          <div v-if="liveConnected && !liveStatus.locateOnly && (liveStatus.runActive || liveStatus.runPointCount > 0)" class="live-run-line">
            <span>已录 {{ formatDurationSec(liveStatus.runElapsedSec) }}</span>
            <span>{{ liveStatus.runStopCount }} 处停留</span>
          </div>

          <div v-if="liveConnected && liveStatus.locateOnly && devMode" class="live-analysis-card">
            <div class="live-analysis-head">
              <span>位置分析 · 不记录路线</span>
              <strong :class="`st-${poseState?.status ?? 'idle'}`">{{ livePoseStatusLabel }}</strong>
            </div>
            <div class="telemetry-mini">
              <div>
                <span>楼层</span>
                <strong>{{ livePositionAnalysis.layerText }}</strong>
              </div>
              <div>
                <span>置信度</span>
                <code>{{ livePositionAnalysis.confidenceText }}</code>
              </div>
              <div class="span-2">
                <span>坐标 (X, Y, Z)</span>
                <code>{{ livePositionAnalysis.coordText }}</code>
              </div>
              <div>
                <span>朝向 / 视角</span>
                <code>{{ livePositionAnalysis.headingText }}</code>
              </div>
              <div>
                <span>匹配 / 外环</span>
                <code>{{ livePositionAnalysis.qualityText }}</code>
              </div>
              <div class="span-2">
                <span>承载面</span>
                <code>{{ livePositionAnalysis.surfaceText }}</code>
              </div>
              <div v-if="livePositionAnalysis.nearestZoneText" class="span-2">
                <span>最近区域</span>
                <strong>{{ livePositionAnalysis.nearestZoneText }}</strong>
              </div>
              <div v-if="livePositionAnalysis.nearestSpotText" class="span-2">
                <span>最近点位</span>
                <strong>{{ livePositionAnalysis.nearestSpotText }}</strong>
              </div>
            </div>
          </div>

          <div v-if="liveConnected && devMode" class="pop-sec sec-divider">
            <div class="pop-sec-head">
              <span>采集目标</span>
              <button class="text-action" @click="refreshLiveWindows">刷新</button>
            </div>
            <button
              class="ui-select-trigger"
              :class="{ open: openDropdownKey === 'liveTarget' }"
              @click.stop="openLiveTargetDropdown($event)"
              aria-haspopup="listbox"
              :aria-expanded="openDropdownKey === 'liveTarget'"
            >
              <span class="ui-select-val">{{ liveTargetLabel }}</span>
              <svg class="ui-select-caret" :class="{ open: openDropdownKey === 'liveTarget' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 11.2a.8.8 0 0 1-.67-.36l-3.6-5.5A.8.8 0 0 1 4.4 4h7.2a.8.8 0 0 1 .67 1.24l-3.6 5.5a.8.8 0 0 1-.67.46Z" />
              </svg>
            </button>
          </div>

          <div class="flat-switch-list sec-divider">
            <button class="flat-switch-row" @click="liveFollowCamera = !liveFollowCamera">
              <span>镜头跟随</span>
              <span class="ui-switch" :class="{ on: liveFollowCamera }"></span>
            </button>
            <button
              v-if="liveConnected && liveStatus.desktopWindow"
              class="flat-switch-row"
              @click="toggleLiveTopmost(!liveStatus.alwaysOnTop)"
            >
              <span>窗口置顶</span>
              <span class="ui-switch" :class="{ on: liveStatus.alwaysOnTop }"></span>
            </button>
            <button
              v-if="liveConnected && devMode"
              class="flat-switch-row"
              @click="toggleLivePreview(!livePreviewOn)"
            >
              <span>对齐预览</span>
              <span class="ui-switch" :class="{ on: livePreviewOn }"></span>
            </button>
          </div>

          <div v-if="liveConnected && devMode && !liveStatus.locateOnly && poseState" class="telemetry-mini">
            <div><span>状态</span><strong :class="`st-${poseState.status}`">{{ livePoseStatusLabel }}</strong></div>
            <div>
              <span>坐标</span>
              <code>{{ poseState.currentPose ? `${poseState.currentPose.x.toFixed(1)}, ${poseState.currentPose.z.toFixed(1)}` : '—' }}</code>
            </div>
          </div>

          <div v-if="liveConnected && devMode && livePreviewOn" class="live-preview-box">
            <img v-if="livePreviewUrl" :src="livePreviewUrl" alt="小地图匹配预览" class="live-preview-img" />
            <div v-else class="live-preview-empty">等待小地图画面...</div>
          </div>
        </div>
      </section>
    </transition>

    <!-- ROUTE PLANNER & SAVED ROUTE REVIEW POPOVER -->
    <transition name="zzz-pop">
      <section v-if="routeOpen && bundle" class="zzz-popover zzz-legend-shell route-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>路线</span>
          <button class="panel-close-btn" @click="routeOpen = false" aria-label="关闭路线" title="关闭">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 4 12 12M12 4 4 12" />
            </svg>
          </button>
        </div>

        <div class="legend-tray route-tray" @scroll="closeGlobalDropdown">
          <div class="seg-track">
            <button class="seg-item" :class="{ active: routeTab === 'saved' }" @click="openSavedRoutesTab">
              路线记录<span v-if="savedRoutes.length" class="tab-count">{{ savedRoutes.length }}</span>
            </button>
            <button class="seg-item" :class="{ active: routeTab === 'videos' }" @click="openTutorialVideosTab">
              学习视频
            </button>
          </div>

          <template v-if="routeTab === 'saved'">
            <!-- View B: Active Route Detail -->
            <template v-if="activeSavedRoute">
              <div class="saved-detail-nav">
                <button class="saved-back-btn" @click="clearSavedRouteView">← 全部路线</button>
                <span class="saved-floor-meta">{{ (activeSavedRoute.stats.floors || []).map((f) => `${f}F`).join(' / ') }}</span>
              </div>

              <div class="saved-title-block">
                <strong>{{ activeSavedRoute.title }}</strong>
              </div>

              <div class="route-mode-btns">
                <button
                  class="ui-btn ui-btn-play"
                  :class="{ active: savedRoutePlaying }"
                  @click="toggleSavedRoutePlay"
                >
                  {{ savedRoutePlaying ? '⏸ 暂停' : '▶ 播放' }}
                </button>
                <button
                  v-if="isLocalLiveHost"
                  class="ui-btn ui-btn-follow"
                  :class="{ active: routeFollowing }"
                  @click="toggleSavedRouteFollow"
                >
                  {{ routeFollowing ? '■ 结束跟跑' : '◎ 跟跑' }}
                </button>
                <a
                  v-else
                  class="ui-btn ui-btn-follow"
                  style="text-decoration: none;"
                  :href="desktopExeLocalUrl"
                  :download="desktopExeFileName"
                  title="下载 Windows 桌面端开启实时小地图视觉跟跑"
                >
                  ⬇ 下载桌面端跟跑
                </a>
              </div>

              <!-- Follow-along status bar: shown while 跟跑 is active -->
              <div v-if="routeFollowing" class="follow-status-bar">
                <span class="live-status-dot" :class="liveCardTone"></span>
                <span class="follow-status-text">{{ routeFollowStatusText }}</span>
                <button v-if="isLocalLiveHost && !liveConnected" class="text-action" @click="connectLiveWs(true)">重连</button>
                <button v-else-if="poseState?.currentPose" class="text-action" @click="resumeFollowOnPlayer(false)">居中</button>
              </div>

              <div class="saved-util-bar">
                <button class="saved-overview-btn" @click="fitActiveSavedRouteFloors">
                  ◎ 居中显示完整路线
                </button>
              </div>

              <div v-if="activeSavedRoute.timeline?.length" class="saved-tl-section">
                <button class="saved-tl-toggle" @click="savedTimelineOpen = !savedTimelineOpen">
                  <span>路线节点（{{ activeSavedRoute.timeline.length }}）</span>
                  <span class="tl-arrow" :class="{ open: savedTimelineOpen }">▾</span>
                </button>
                <ol v-if="savedTimelineOpen" class="saved-timeline">
                  <li
                    v-for="(item, idx) in activeSavedRoute.timeline"
                    :key="`${item.kind}-${idx}-${item.tMs}`"
                    :class="{
                      active: selectedTimelineIdx === idx || (Boolean(highlightedStopId) && item.id === highlightedStopId),
                      expanded: selectedTimelineIdx === idx && Boolean(item.detail),
                    }"
                    @click="onClickSavedTimelineItem(item, idx)"
                  >
                    <div class="tl-row">
                      <span class="tl-badge" :class="`tl-${item.kind}`">
                        {{
                          item.kind === 'start'
                            ? '起'
                            : item.kind === 'end'
                              ? '终'
                              : item.kind === 'loot'
                                ? '箱'
                                : item.kind === 'interact'
                                  ? '机'
                                  : item.kind === 'combat'
                                    ? '战'
                                    : item.kind === 'stay'
                                      ? '停'
                                      : '梯'
                        }}
                      </span>
                      <span class="tl-label">{{ item.label }}</span>
                      <span v-if="item.detail" class="tl-detail-caret" :class="{ open: selectedTimelineIdx === idx }">▾</span>
                      <code class="tl-time">{{ formatDurationSec(item.tMs / 1000) }}</code>
                    </div>
                    <p v-if="selectedTimelineIdx === idx && item.detail" class="tl-detail" @click.stop>
                      {{ item.detail }}
                    </p>
                  </li>
                </ol>
              </div>
            </template>

            <!-- View A: Clean Saved Routes List -->
            <template v-else>
              <div v-if="savedRoutes.length === 0" class="saved-empty">
                暂无路线记录，可在「实时定位」中记录后保存。
              </div>
              <div v-else class="saved-route-list">
                <div
                  v-for="item in savedRoutes"
                  :key="item.id"
                  class="saved-route-item"
                  @click="loadAndShowSavedRoute(item.id)"
                >
                  <div class="saved-item-top">
                    <strong>{{ item.title }}</strong>
                    <button
                      v-if="isLocalLiveHost"
                      class="saved-del-btn"
                      title="删除路线"
                      aria-label="删除路线"
                      @click.stop="deleteSavedRoute(item.id)"
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
                        <path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8" />
                      </svg>
                    </button>
                  </div>
                  <div class="saved-item-meta">
                    <span>{{ (item.stats?.floors || []).map((f) => `${f}F`).join(' / ') || '1F' }}</span>
                    <template v-if="item.stats?.durationSec">
                      <span>·</span>
                      <span>{{ formatDurationSec(item.stats.durationSec) }}</span>
                    </template>
                  </div>
                </div>
              </div>
            </template>
          </template>

          <template v-else-if="routeTab === 'videos'">
            <!-- View B: Active Whitelisted Bilibili Video Detail -->
            <template v-if="activeTutorialVideo">
              <div class="saved-detail-nav">
                <button class="saved-back-btn" @click="closeTutorialVideo">← 返回</button>
              </div>

              <div class="saved-title-block">
                <strong class="video-title-ellipsis" :title="activeTutorialVideo.title">{{ activeTutorialVideo.title }}</strong>
              </div>

              <!-- Launch Controls (Desktop: embedded window; Web: external Bilibili + extension) -->
              <div class="route-mode-btns">
                <button
                  v-if="hasEmbeddedVideoBridge"
                  class="ui-btn ui-btn-play"
                  :class="{ active: tutorialVideoSyncSource === 'embedded' }"
                  @click="openEmbeddedBilibiliWindow"
                >
                  {{ tutorialVideoSyncSource === 'embedded' ? '↻ 重开内置窗' : '📺 内置 B 站看' }}
                </button>
                <button
                  v-else
                  class="ui-btn ui-btn-follow"
                  :class="{ active: tutorialVideoSyncSource === 'extension' }"
                  @click="openBilibiliLink(activeTutorialVideo.url)"
                >
                  ↗ 去 B 站观看
                </button>
                <button
                  v-if="hasEmbeddedVideoBridge"
                  class="ui-btn ui-btn-follow"
                  @click="openDownloadUrl(extensionRemoteUrl)"
                >
                  ⬇ 下载浏览器插件
                </button>
                <a
                  v-else
                  class="ui-btn ui-btn-follow"
                  style="text-decoration: none;"
                  :href="extensionLocalUrl"
                  :download="extensionFileName"
                >
                  ⬇ 下载浏览器插件
                </a>
              </div>

              <div class="video-sync-bar">
                <span class="video-sync-dot" :class="{ live: tutorialVideoPlaying, ready: tutorialVideoSyncSource !== 'none' }"></span>
                <span class="video-sync-bar-text">{{ tutorialVideoStatusLabel }}</span>
                <span class="video-source-pill" :class="`src-${tutorialVideoSyncSource}`">
                  {{
                    tutorialVideoSyncSource === 'embedded'
                      ? '内置同步'
                      : tutorialVideoSyncSource === 'extension'
                        ? '扩展同步'
                        : '待同步'
                  }}
                </span>
              </div>

              <div class="saved-scrubber-row">
                <input
                  type="range"
                  class="saved-scrubber saved-scrubber-readonly"
                  min="0"
                  :max="Math.max(1, activeTutorialVideo.durationSec)"
                  :value="tutorialVideoTimeSec"
                  step="0.2"
                  disabled
                  aria-label="视频同步进度（只读）"
                  title="单向只读同步，请在 B 站播放器内控制播放与进度"
                />
                <div class="saved-time-row">
                  <span>{{ formatDurationSec(tutorialVideoTimeSec) }} / {{ formatDurationSec(activeTutorialVideo.durationSec) }}</span>
                </div>
              </div>

              <div v-if="tutorialVideoLoadError" class="video-dock-error">
                {{ tutorialVideoLoadError }}
              </div>

              <!-- 仅单向只读同步白名单视频播放进度，不控制 B 站播放器、不托管视频、不读取账号或 Cookie；视频版权归原 UP 主所有。 -->
            </template>

            <!-- View A: Whitelisted Tutorial Video List -->
            <template v-else>
              <div v-if="tutorialVideos.length === 0" class="saved-empty">
                暂无白名单学习视频。
              </div>
              <div v-else class="saved-route-list">
                <div
                  v-for="vid in tutorialVideos"
                  :key="vid.id"
                  class="saved-route-item video-list-item"
                  @click="openTutorialVideo(vid)"
                >
                  <div class="saved-item-top">
                    <strong :title="vid.title">{{ vid.title }}</strong>
                    <span v-if="vid.badge" class="video-badge">{{ vid.badge }}</span>
                  </div>
                  <div class="saved-item-meta">
                    <span>{{ (vid.floors || []).map((f) => `${f}F`).join(' / ') || '1F' }}</span>
                    <span>·</span>
                    <span>{{ formatDurationSec(vid.durationSec) }}</span>
                  </div>
                </div>
              </div>
            </template>
          </template>
        </div>
      </section>
    </transition>

    <!-- DOWNLOADS & UPDATE POPOVER -->
    <transition name="zzz-pop">
      <section v-if="downloadsOpen" class="zzz-popover zzz-legend-shell downloads-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>下载</span>
          <button class="panel-close-btn" @click="downloadsOpen = false" aria-label="关闭下载" title="关闭">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 4 12 12M12 4 4 12" />
            </svg>
          </button>
        </div>

        <div class="legend-tray downloads-tray">
          <!-- Card 1: Windows Desktop .exe -->
          <div class="dl-card">
            <div class="dl-card-head">
              <strong>Windows 桌面端 (.exe)</strong>
              <span class="dl-ver-pill">v{{ latestDesktopVersion }}</span>
            </div>
            <p class="dl-card-desc">
              <template v-if="isLocalLiveHost">
                当前版本 <code>v{{ CLIENT_VERSION }}</code>
                <span v-if="downloadsChecking" class="dl-status-tag checking">检查更新中...</span>
                <span v-else-if="hasNewDesktopExeVersion" class="dl-status-tag newer">发现新版 v{{ latestDesktopVersion }}</span>
                <span v-else-if="downloadsRemoteChecked" class="dl-status-tag latest">已是最新</span>
                <span v-else class="dl-status-tag muted">未连上更新源</span>
              </template>
              <template v-else>
                实时视觉分析小地图角色定位，辅助跑图。
              </template>
            </p>
            <div class="dl-card-actions">
              <template v-if="isLocalLiveHost">
                <button
                  class="ui-btn dl-primary-btn"
                  :class="{ highlight: hasNewDesktopExeVersion }"
                  @click="openDownloadUrl(desktopExeRemoteUrl)"
                >
                  {{ hasNewDesktopExeVersion ? `⬇ 下载最新版 v${latestDesktopVersion}` : `↗ 下载链接 (v${latestDesktopVersion})` }}
                </button>
                <button
                  class="dl-recheck-btn"
                  :disabled="downloadsChecking"
                  @click="refreshDownloadsManifest(true)"
                  title="重新检查最新版本"
                >
                  ↻
                </button>
              </template>
              <template v-else>
                <a
                  class="ui-btn dl-primary-btn highlight"
                  :href="desktopExeLocalUrl"
                  :download="desktopExeFileName"
                >
                  ⬇ 下载桌面端{{ desktopExeSizeLabel ? ` (${desktopExeSizeLabel})` : '' }}
                </a>
              </template>
            </div>
          </div>

          <!-- Card 2: Browser Sync Extension (.zip) -->
          <div class="dl-card">
            <div class="dl-card-head">
              <strong>浏览器同步扩展</strong>
              <span class="dl-ver-pill">v{{ latestExtensionVersion }}</span>
            </div>
            <p class="dl-card-desc">
              Chrome / Edge 零权限扩展，在自己浏览器看 B 站白名单视频同步角色位置。
              <template v-if="!isLocalLiveHost && extensionVersion">
                <span class="dl-status-tag" :class="hasNewExtensionVersion ? 'newer' : 'latest'">
                  {{ hasNewExtensionVersion ? `当前 v${extensionVersion} · 可更新` : `已安装 v${extensionVersion}` }}
                </span>
              </template>
            </p>
            <div class="dl-card-actions">
              <template v-if="isLocalLiveHost">
                <button
                  class="ui-btn dl-secondary-btn"
                  @click="openDownloadUrl(extensionRemoteUrl)"
                >
                  ↗ 下载浏览器插件 (.zip{{ extensionSizeLabel ? ` · ${extensionSizeLabel}` : '' }})
                </button>
              </template>
              <template v-else>
                <a
                  class="ui-btn dl-secondary-btn"
                  :href="extensionLocalUrl"
                  :download="extensionFileName"
                >
                  ⬇ 下载浏览器插件 (.zip{{ extensionSizeLabel ? ` · ${extensionSizeLabel}` : '' }})
                </a>
              </template>
            </div>
            <p class="dl-install-tip">
              解压后打开扩展页 → 开启「开发者模式」→ 加载已解压的扩展程序
            </p>
          </div>
        </div>
      </section>
    </transition>

    <!-- SETTINGS & DEVELOPER MODE POPOVER -->
    <transition name="zzz-pop">
      <section v-if="settingsOpen" class="zzz-popover zzz-legend-shell settings-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>设置</span>
          <button class="panel-close-btn" @click="settingsOpen = false" aria-label="关闭设置" title="关闭">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 4 12 12M12 4 4 12" />
            </svg>
          </button>
        </div>

        <div class="legend-tray settings-tray" @scroll="closeGlobalDropdown">
          <div class="flat-switch-list">
            <button class="flat-switch-row" @click="setPureMode(!miniMode)">
              <span class="flat-switch-copy">
                <strong>纯净模式</strong>
                <small>隐藏四周界面，右上角仅保留设置按钮</small>
              </span>
              <span class="ui-switch" :class="{ on: miniMode }"></span>
            </button>
            <button
              v-for="row in displaySettingRows"
              :key="row.key"
              class="flat-switch-row"
              @click="setDisplaySetting(row.key, !viewOpts[row.key])"
            >
              <span class="flat-switch-copy">
                <strong>{{ row.label }}</strong>
                <small v-if="row.desc">{{ row.desc }}</small>
              </span>
              <span class="ui-switch" :class="{ on: viewOpts[row.key] }"></span>
            </button>
          </div>

          <div class="sec-divider">
            <button class="flat-switch-row" @click="setDevMode(!devMode)">
              <span class="flat-switch-copy">
                <strong class="dev-label">开发者模式</strong>
                <small>版本、位姿回放与性能监控</small>
              </span>
              <span class="ui-switch" :class="{ on: devMode }"></span>
            </button>
          </div>

          <!-- Developer Console Section (hidden from ordinary players unless enabled) -->
          <div v-if="devMode" class="dev-console-body">
            <div class="perf-strip">
              <div><span>FPS</span><strong>{{ perfStats.fps }}</strong></div>
              <div><span>耗时</span><strong>{{ perfStats.frameMs }}ms</strong></div>
              <div><span>DC</span><strong>{{ perfStats.drawCalls }}</strong></div>
              <div><span>面数</span><strong>{{ Math.round(perfStats.triangles / 1000) }}k</strong></div>
            </div>

            <div class="dev-ver-line">
              <span>地图版本</span>
              <code>{{ activeVersion }}</code>
            </div>
            <p class="dev-status-text">{{ syncStatusNote }}</p>
            <div class="dev-btn-grid">
              <button
                class="ui-btn mini"
                :class="{ 'ui-btn-accent': activeVersion === 'v1.0.0' }"
                @click="switchVersion('v1.0.0')"
              >
                v1.0.0
              </button>
              <button class="ui-btn mini" :class="{ 'ui-btn-accent': replayOpen }" @click="toggleReplayPanel">
                位姿回放器
              </button>
            </div>

            <div class="dev-pose-panel">
              <div class="dev-ver-line">
                <span>当前位置</span>
                <code :title="devCurrentPoseText || '等待实时定位或点击地图点位'">
                  {{ devCurrentPoseShort || '未定位' }}
                </code>
              </div>
              <div class="dev-btn-grid">
                <button
                  class="ui-btn mini"
                  :disabled="!devCurrentPoseText"
                  @click="copyCurrentDevPose"
                >
                  {{ copiedDevPose ? '✓ 已复制' : '复制位置' }}
                </button>
                <button
                  class="ui-btn mini"
                  :disabled="!devCurrentPoseText"
                  @click="appendDevPoseToBatch"
                >
                  + 记录{{ devRecordedPoses.length ? ` (${devRecordedPoses.length})` : '' }}
                </button>
              </div>
              <div v-if="devRecordedPoses.length > 0" class="dev-btn-grid">
                <button class="ui-btn mini ui-btn-accent" @click="copyAllDevPoses">
                  {{ copiedDevBatch ? '✓ 已复制全部' : `复制全部 (${devRecordedPoses.length})` }}
                </button>
                <button class="ui-btn mini" @click="clearDevRecordedPoses">
                  清空记录
                </button>
              </div>
            </div>
          </div>

          <div v-if="isLocalLiveHost" class="sec-divider">
            <a
              class="settings-github-link"
              href="https://github.com/YYsuni/zzz-blackwater-map"
              target="_blank"
              rel="noopener noreferrer"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path
                  fill-rule="evenodd"
                  clip-rule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
                />
              </svg>
              <span>GitHub 开源仓库</span>
              <span class="gh-ext">↗</span>
            </a>
          </div>
        </div>
      </section>
    </transition>

    <!-- DEVELOPER PLAYERPOSE v1 REPLAY DEBUGGER (Unified ZZZ Dark Hardware Shell) -->
    <transition name="zzz-pop">
      <section v-if="devMode && replayOpen" class="zzz-replay-panel zzz-legend-shell" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>DEV · 位姿合成回放</span>
          <button class="zzz-red-x" @click="replayOpen = false" aria-label="关闭回放器" title="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
              <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
            </svg>
          </button>
        </div>

        <div class="legend-tray" @scroll="closeGlobalDropdown">
          <div class="replay-tag">{{ replayBannerText }}</div>
          <div class="btn-pair four">
            <button class="zzz-btn mini primary" @click="loadDemoReplay">Demo</button>
            <button class="zzz-btn mini" @click="triggerJsonlImport">导入</button>
            <button class="zzz-btn mini" @click="toggleReplayPlay" :disabled="replayEvents.length === 0">
              {{ replayPlaying ? '暂停' : '播放' }}
            </button>
            <button class="zzz-btn mini" @click="stepReplay(1)" :disabled="replayIdx >= replayEvents.length - 1">
              下帧
            </button>
          </div>
          <input
            ref="jsonlInputRef"
            type="file"
            accept=".jsonl,.txt"
            style="display: none"
            @change="onJsonlFileSelected"
          />
          <div v-if="replayEvents.length > 0" class="replay-scrub">
            <div class="scrub-head">
              <span>seq {{ currentReplaySeq }} ({{ replayIdx + 1 }}/{{ replayEvents.length }})</span>
              <div class="zzz-dd-wrap">
                <button
                  class="zzz-dd-trigger compact-dd"
                  :class="{ open: openDropdownKey === 'replaySpeed' }"
                  @click.stop="openReplaySpeedDropdown($event)"
                  aria-haspopup="listbox"
                  :aria-expanded="openDropdownKey === 'replaySpeed'"
                >
                  <span class="dd-val">{{ replaySpeed }}x</span>
                  <svg class="dd-caret" :class="{ open: openDropdownKey === 'replaySpeed' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                  </svg>
                </button>
              </div>
            </div>
            <input
              type="range"
              min="0"
              :max="replayEvents.length - 1"
              :value="Math.max(0, replayIdx)"
              @input="jumpToReplayIndex(Number(($event.target as HTMLInputElement).value))"
            />
          </div>
          <div v-if="poseState" class="telemetry-mini">
            <div><span>状态</span><strong :class="`st-${poseState.status}`">{{ poseState.status }}</strong></div>
            <div><span>置信度</span><code>{{ (poseState.confidence * 100).toFixed(0) }}%</code></div>
            <div>
              <span>楼层/层</span>
              <code>{{ poseState.currentPose ? `${poseState.currentPose.floor}F/${poseState.currentPose.sublayerId}` : (poseState.activeLinkId ?? '—') }}</code>
            </div>
            <div><span>轨迹段</span><code>{{ poseState.trailSegments.length }} 段 (拒 {{ poseState.rejectedCount }})</code></div>
          </div>
          <div class="minimap-box">
            <canvas ref="minimapCanvasRef" width="144" height="144" class="minimap-canvas"></canvas>
          </div>
        </div>
      </section>
    </transition>

    <!-- COMPACT FLOATING VIDEO SYNC BAR (Side Panel Embed Mode Only - Auto-locked to active Bilibili video) -->
    <transition name="zzz-toast">
      <div
        v-if="isSidePanelEmbed && activeTutorialVideo && !isPureMiniView"
        class="sidepanel-video-dock"
        :class="{ 'is-free-browse': videoAutoFollowPausedByUser }"
        @click.stop="resumeTutorialVideoFollow"
        :title="videoAutoFollowPausedByUser ? '点击回到当前视频角色位置' : activeTutorialVideo.title"
      >
        <div class="spv-row">
          <span class="video-sync-dot" :class="{ live: tutorialVideoPlaying, ready: tutorialVideoSyncSource !== 'none' }"></span>
          <strong class="spv-title" :title="activeTutorialVideo.title">{{ activeTutorialVideo.title }}</strong>
          <span v-if="videoAutoFollowPausedByUser" class="spv-refocus">回到角色</span>
          <span class="spv-time">
            {{ formatDurationSec(tutorialVideoTimeSec) }} / {{ formatDurationSec(activeTutorialVideo.durationSec) }}
          </span>
        </div>
        <div class="spv-bar">
          <div
            class="spv-bar-fill"
            :style="{
              width: `${Math.min(100, Math.max(0, (tutorialVideoTimeSec / Math.max(1, activeTutorialVideo.durationSec)) * 100))}%`,
            }"
          ></div>
        </div>
      </div>
    </transition>

    <!-- BOTTOM HUD BAR (Hidden in Pure Mini Radar Mode) -->
    <footer v-if="!isPureMiniView" class="zzz-bottom-hud">
      <!-- Bottom-Left: Official Mouse Hints + Compact Floor Drop-Up + View Mode Drop-Up -->
      <div v-if="!isRoutePlaybackBarActive" class="bottom-left-group" @click.stop>
        <div v-if="!isMobile && !isSidePanelEmbed" class="gesture-hints">
          <div class="gesture-row">
            <svg class="mouse-hint-ico" viewBox="0 0 32 32" aria-hidden="true">
              <rect x="4" y="2.5" width="18" height="25" rx="9" fill="#323438" />
              <rect x="6.2" y="4.7" width="13.6" height="20.6" rx="6.8" fill="#08080a" />
              <!-- Left button highlighted in ZZZ neon yellow -->
              <path d="M13 5.7V14H7.2V11.5C7.2 8.2 9.7 5.7 13 5.7Z" fill="#e8ee00" />
              <rect x="11.4" y="7.6" width="3.2" height="5.4" rx="1.6" fill="#3a3c42" stroke="#08080a" stroke-width="1.3" />
              <g transform="translate(21.8 21.8)">
                <path
                  d="M0 -6.8 L2.4 -3.1 L6.8 0 L2.4 3.1 L0 6.8 L-2.4 3.1 L-6.8 0 L-2.4 -3.1 Z"
                  fill="#08080a"
                  stroke="#08080a"
                  stroke-width="2.5"
                  stroke-linejoin="round"
                />
                <polygon points="0,-6.2 2,-2.9 -2,-2.9" fill="#ffffff" />
                <polygon points="0,6.2 2,2.9 -2,2.9" fill="#ffffff" />
                <polygon points="-6.2,0 -2.9,-2 -2.9,2" fill="#ffffff" />
                <polygon points="6.2,0 2.9,-2 2.9,2" fill="#ffffff" />
                <circle cx="0" cy="0" r="1.4" fill="#08080a" />
              </g>
            </svg>
            <span class="gesture-label">{{ cameraMode === 'free' ? '旋转' : '平移' }}</span>
          </div>
          <div class="gesture-row">
            <svg class="mouse-hint-ico" viewBox="0 0 32 32" aria-hidden="true">
              <rect x="4" y="2.5" width="18" height="25" rx="9" fill="#323438" />
              <rect x="6.2" y="4.7" width="13.6" height="20.6" rx="6.8" fill="#08080a" />
              <!-- Right button highlighted in ZZZ neon yellow -->
              <path d="M13 5.7V14H18.8V11.5C18.8 8.2 16.3 5.7 13 5.7Z" fill="#e8ee00" />
              <rect x="11.4" y="7.6" width="3.2" height="5.4" rx="1.6" fill="#3a3c42" stroke="#08080a" stroke-width="1.3" />
              <g transform="translate(21.8 21.8)">
                <path
                  d="M0 -6.8 L2.4 -3.1 L6.8 0 L2.4 3.1 L0 6.8 L-2.4 3.1 L-6.8 0 L-2.4 -3.1 Z"
                  fill="#08080a"
                  stroke="#08080a"
                  stroke-width="2.5"
                  stroke-linejoin="round"
                />
                <polygon points="0,-6.2 2,-2.9 -2,-2.9" fill="#ffffff" />
                <polygon points="0,6.2 2,2.9 -2,2.9" fill="#ffffff" />
                <polygon points="-6.2,0 -2.9,-2 -2.9,2" fill="#ffffff" />
                <polygon points="6.2,0 2.9,-2 2.9,2" fill="#ffffff" />
                <circle cx="0" cy="0" r="1.4" fill="#08080a" />
              </g>
            </svg>
            <span class="gesture-label">{{ cameraMode === 'free' ? '平移' : '旋转' }}</span>
          </div>
        </div>

        <div v-if="bundle" class="bottom-left-pills">
          <!-- 1. Compact Floor & Sublayer Drop-Up -->
          <div class="dropup-anchor">
            <transition name="zzz-dropup">
              <div v-if="floorMenuOpen" class="zzz-floor-dropup" role="menu" aria-label="楼层与分层选择">
                <div class="floor-drop-list">
                  <button
                    v-for="fl in floorRailItems"
                    :key="fl.floor"
                    class="floor-drop-item"
                    :class="{ active: activeFloor === fl.floor }"
                    @click="selectFloorFromMenu(fl.floor)"
                  >
                    <span v-if="activeFloor === fl.floor" class="floor-pin-diamond" aria-hidden="true">
                      <svg viewBox="0 0 32 32">
                        <defs>
                          <clipPath id="zzzFloorGemClip">
                            <path d="M16 3.2C18.3 3.2 20 5.1 22.3 9.7 24.5 14 26.3 17.2 25.4 20.1 24.4 23.1 19.3 28.6 16 28.6 12.7 28.6 7.6 23.1 6.6 20.1 5.7 17.2 7.5 14 9.7 9.7 12 5.1 13.7 3.2 16 3.2Z" />
                          </clipPath>
                          <linearGradient id="zzzGemBase" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#fff8b5" />
                            <stop offset="30%" stop-color="#ffd038" />
                            <stop offset="66%" stop-color="#f38610" />
                            <stop offset="100%" stop-color="#c64e05" />
                          </linearGradient>
                          <linearGradient id="zzzGemBelly" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#f59216" stop-opacity="0.72" />
                            <stop offset="55%" stop-color="#e16c08" stop-opacity="0.92" />
                            <stop offset="100%" stop-color="#bc4604" stop-opacity="1" />
                          </linearGradient>
                          <radialGradient id="zzzGemSpec" cx="50%" cy="22%" r="48%">
                            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92" />
                            <stop offset="48%" stop-color="#fff39b" stop-opacity="0.58" />
                            <stop offset="100%" stop-color="#ffd038" stop-opacity="0" />
                          </radialGradient>
                        </defs>
                        <g clip-path="url(#zzzFloorGemClip)">
                          <rect x="0" y="0" width="32" height="32" fill="url(#zzzGemBase)" />
                          <path d="M4 18.2Q16 13.4 28 18.2L28 31L4 31Z" fill="url(#zzzGemBelly)" />
                          <ellipse cx="16" cy="8.4" rx="7.2" ry="6.4" fill="url(#zzzGemSpec)" />
                        </g>
                        <path
                          d="M16 3.2C18.3 3.2 20 5.1 22.3 9.7 24.5 14 26.3 17.2 25.4 20.1 24.4 23.1 19.3 28.6 16 28.6 12.7 28.6 7.6 23.1 6.6 20.1 5.7 17.2 7.5 14 9.7 9.7 12 5.1 13.7 3.2 16 3.2Z"
                          fill="none"
                          stroke="#08080a"
                          stroke-width="2.9"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </span>
                    <span class="floor-drop-name">{{ fl.name }}</span>
                    <span class="floor-drop-code">{{ fl.code }}</span>
                  </button>
                </div>

                <div class="floor-drop-subsec">
                  <div class="floor-subsec-title">{{ activeFloor === 0 ? '总览排列' : '当前分层' }}</div>
                  <div class="floor-subsec-pills">
                    <template v-if="activeFloor === 0">
                      <button :class="{ active: !viewOpts.stackOverview }" @click="setStackOverview(false)">并排总览</button>
                      <button :class="{ active: viewOpts.stackOverview }" @click="setStackOverview(true)">叠层透视</button>
                    </template>
                    <template v-else>
                      <button :class="{ active: activeSublayer === null }" @click="selectSublayer(null)">全部</button>
                      <button
                        v-for="sub in currentFloorSublayers"
                        :key="sub.id"
                        :class="{ active: activeSublayer === sub.id }"
                        @click="selectSublayer(sub.id)"
                      >
                        {{ sub.name }}
                      </button>
                    </template>
                  </div>
                </div>
              </div>
            </transition>

            <button
              class="zzz-floor-trigger"
              :class="{ open: floorMenuOpen }"
              @click="toggleFloorMenu"
              aria-haspopup="menu"
              :aria-expanded="floorMenuOpen"
              title="切换楼层与分层"
            >
              <span class="trigger-main">
                <span class="trigger-name">{{ activeFloorMeta.name }}</span>
                <span v-if="activeSublayerBadge" class="trigger-sub-badge">{{ activeSublayerBadge }}</span>
              </span>
              <svg class="trigger-caret" :class="{ open: floorMenuOpen }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 4.2a1 1 0 0 1 .84.46l4.6 7.1A1 1 0 0 1 12.6 13.3H3.4a1 1 0 0 1-.84-1.54l4.6-7.1A1 1 0 0 1 8 4.2Z" />
              </svg>
            </button>
          </div>

          <!-- 2. Compact Camera Mode & Exploded View Drop-Up -->
          <div class="dropup-anchor">
            <transition name="zzz-dropup">
              <div v-if="viewMenuOpen" class="zzz-floor-dropup view-dropup" role="menu" aria-label="视角与爆炸展开">
                <div class="floor-drop-list">
                  <button
                    v-for="m in cameraModeOptions"
                    :key="m.id"
                    class="floor-drop-item"
                    :class="{ active: cameraMode === m.id }"
                    @click="selectCameraModeFromMenu(m.id)"
                  >
                    <span class="floor-drop-name">{{ m.label }}</span>
                    <span class="floor-drop-code">{{ m.tag }}</span>
                  </button>
                </div>

                <div class="floor-drop-subsec">
                  <div class="exp-head">
                    <span class="floor-subsec-title">建筑分层爆炸展开</span>
                    <strong class="exp-val">{{ Math.round(viewOpts.explodedFactor * 100) }}%</strong>
                  </div>
                  <input
                    type="range"
                    class="zzz-inline-range"
                    min="0"
                    max="1"
                    step="0.05"
                    v-model.number="viewOpts.explodedFactor"
                    @input="syncOptions"
                    aria-label="建筑爆炸展开比例"
                  />
                </div>
              </div>
            </transition>

            <button
              class="zzz-floor-trigger view-trigger"
              :class="{ open: viewMenuOpen }"
              @click="toggleViewMenu"
              aria-haspopup="menu"
              :aria-expanded="viewMenuOpen"
              title="切换视角模式与爆炸展开"
            >
              <span class="trigger-main">
                <span class="trigger-name">{{ activeCameraModeLabel }}</span>
                <span v-if="viewOpts.explodedFactor > 0.01" class="trigger-sub-badge">
                  爆炸 {{ Math.round(viewOpts.explodedFactor * 100) }}%
                </span>
              </span>
              <svg class="trigger-caret" :class="{ open: viewMenuOpen }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 4.2a1 1 0 0 1 .84.46l4.6 7.1A1 1 0 0 1 12.6 13.3H3.4a1 1 0 0 1-.84-1.54l4.6-7.1A1 1 0 0 1 8 4.2Z" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Bottom-Center: Route Playback Bar (when playing/scrubbing) or Official Floating ZZZ Zoom Slider Bar -->
      <div
        class="bottom-center-group"
        :class="{ 'has-route-bar': isRoutePlaybackBarActive }"
        @click.stop
      >
        <div
          v-if="isRoutePlaybackBarActive"
          class="zzz-zoom-bar zzz-route-play-bar"
        >
          <button
            class="zoom-btn route-play-btn"
            :class="{ playing: savedRoutePlaying }"
            @click="toggleSavedRoutePlay"
            :aria-label="savedRoutePlaying ? '暂停播放' : '继续播放'"
            :title="savedRoutePlaying ? '暂停播放' : '继续播放'"
          >
            <svg v-if="savedRoutePlaying" viewBox="0 0 20 20" fill="currentColor">
              <rect x="5" y="4" width="3.6" height="12" rx="1" />
              <rect x="11.4" y="4" width="3.6" height="12" rx="1" />
            </svg>
            <svg v-else viewBox="0 0 20 20" fill="currentColor">
              <path d="M6.5 4.2 15.8 10l-9.3 5.8V4.2Z" />
            </svg>
          </button>
          <input
            type="range"
            class="zoom-range route-play-range"
            min="0"
            :max="Math.max(1, savedRouteTotalSec)"
            :value="savedRoutePlaySec"
            :style="{
              '--pct': `${Math.min(100, Math.max(0, (savedRoutePlaySec / Math.max(1, savedRouteTotalSec)) * 100))}%`,
            }"
            step="0.05"
            @input="onSavedRouteScrub"
            aria-label="路线回放进度"
          />
          <span class="route-play-time-pill">
            {{ formatDurationSec(savedRoutePlaySec) }} / {{ formatDurationSec(savedRouteTotalSec) }}
          </span>
          <button
            class="zoom-btn route-speed-btn"
            @click="cycleSavedRouteSpeed"
            title="切换倍速"
            aria-label="切换倍速"
          >
            {{ savedRoutePlaySpeed }}×
          </button>
          <button
            class="zoom-btn"
            @click="refocusSavedRouteSmartCamera"
            title="回到智能镜头"
            aria-label="回到智能镜头"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="10" cy="10" r="4.2" />
              <path d="M10 2.5v2.4M10 15.1v2.4M2.5 10h2.4M15.1 10h2.4" />
            </svg>
          </button>
          <button
            class="zoom-btn"
            @click="resetSavedRoutePlay"
            title="重置并关闭进度条"
            aria-label="重置并关闭进度条"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4.5 10a5.5 5.5 0 1 0 1.4-3.7L4.5 7.7" />
              <path d="M4.5 4.2v3.5h3.5" />
            </svg>
          </button>
        </div>

        <div v-else class="zzz-zoom-bar">
          <button
            class="zoom-btn"
            :class="{ muted: cameraZoom <= 0.48 }"
            @click="zoomBy(0.78)"
            aria-label="缩小"
            title="缩小"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
              <path d="M5 10h10" />
            </svg>
          </button>
          <input
            type="range"
            class="zoom-range"
            min="0.45"
            max="6"
            step="0.05"
            :value="Math.min(6, Math.max(0.45, cameraZoom))"
            @input="onZoomSlider"
            aria-label="缩放比例"
          />
          <button
            class="zoom-btn"
            :class="{ muted: cameraZoom >= 5.95 }"
            @click="zoomBy(1.28)"
            aria-label="放大"
            title="放大"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round">
              <path d="M5 10h10M10 5v10" />
            </svg>
          </button>
        </div>
      </div>

      <!-- Bottom-Right: Reset View & North Compass -->
      <div v-if="!isRoutePlaybackBarActive" class="bottom-right-group">
        <button class="zzz-circle-btn" @click="fitView" title="复位全图视角">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button class="zzz-compass-btn" @click="setPreset('north')" title="点击正北朝上">
          <svg viewBox="-36 -36 72 72" :style="{ transform: `rotate(${compassDeg}deg)` }">
            <circle cx="0" cy="0" r="30" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.6" />
            <g class="compass-needles">
              <path fill="#e4ec00" d="M0 -21 L6.8 2 L0 -1.5 L-6.8 2 Z" />
              <path fill="#7a7e86" d="M0 21 L6 3 L0 1.2 L-6 3 Z" />
            </g>
          </svg>
        </button>
      </div>
    </footer>

    <!-- WebGL Fallback Notice -->
    <div v-if="using2DFallback" class="zzz-fallback-banner">
      当前环境不支持 WebGL，已自动切换至 2D 浅色平面沙盘模式。
    </div>

    <!-- GLOBAL FLOATING DROPDOWN LAYER (Viewport-fixed so options are never clipped by panel overflow) -->
    <transition name="zzz-pop">
      <div
        v-if="activeDropdown"
        class="zzz-global-dd-menu"
        :class="`variant-${activeDropdown.variant}`"
        :style="activeDropdown.style"
        role="listbox"
        @click.stop
      >
        <button
          v-for="opt in activeDropdown.options"
          :key="opt.value"
          class="zzz-dd-opt"
          :class="{ active: opt.active, 'opt-row': activeDropdown.variant === 'list' }"
          @click="chooseGlobalDropdownOption(opt.value)"
        >
          <template v-if="activeDropdown.variant === 'list'">
            <span class="opt-label">{{ opt.label }}</span>
            <span v-if="opt.subTag" class="opt-floor">{{ opt.subTag }}</span>
          </template>
          <template v-else>{{ opt.label }}</template>
        </button>
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import {
  CLIENT_VERSION,
  PoseSessionController,
  decodeShareUrl,
  loadVerifiedBundle,
  parsePoseJsonl,
  trySwitchBundleVersion,
  type LinkEndpoint,
  type MapBundle,
  type MapLabel,
  type MapLink,
  type PolishedTrailPayload,
  type PoseSessionState,
  type RouteTimelineEntry,
  type SavedRouteDoc,
  type SavedRouteSummary,
  type TacticalCategory,
  type Vec3,
} from "@blackwater/map-core";
import {
  Canvas2DFallback,
  ThreeMapEngine,
  getMarkerIconDataUrl,
  type CameraMode,
  type MapMarkerItem,
  type MarkerIconKey,
  type PerfStats,
  type ViewOptions,
} from "@blackwater/map-three";
import type { RuntimePlatformAdapter } from "./types.js";

function iconUrl(key: MarkerIconKey): string {
  return getMarkerIconDataUrl(key);
}

const props = defineProps<{
  adapter: RuntimePlatformAdapter;
}>();

const stageRef = ref<HTMLElement | null>(null);
const minimapCanvasRef = ref<HTMLCanvasElement | null>(null);
const jsonlInputRef = ref<HTMLInputElement | null>(null);

let engine: ThreeMapEngine | null = null;
let fallback2d: Canvas2DFallback | null = null;
let poseController: PoseSessionController | null = null;
let replayTimer: number | null = null;
let toastTimer: number | null = null;
let livePreviewTimer: number | null = null;

const bundle = ref<MapBundle | null>(null);
const activeVersion = ref("v1.0.0");
const syncStatusNote = ref("SHA-256 基线校验通过");
const using2DFallback = ref(false);
const isMobile = ref(false);

const activeFloor = ref<0 | 1 | 2 | 3>(1);
const activeSublayer = ref<string | null>(null);
const cameraMode = ref<CameraMode>("diorama");
const cameraZoom = ref(1);
const compassDeg = ref(0);
const showElevatorPins = ref(false);
const devMode = ref(false);

const perfStats = reactive<PerfStats>({
  fps: 60,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  mode: "diorama",
});

const viewOpts = reactive<ViewOptions>({
  showBase: true,
  showLinks: true,
  showUnverifiedArcs: true,
  showRedRooms: true,
  showLasers: true,
  showGrid: true,
  showGateLights: false,
  showZoneLabels: true,
  xrayMode: false,
  explodedFactor: 0,
  stackOverview: false,
});

const floorToast = ref<{ code: string; name: string; en: string } | null>(null);

// Popovers & Drawers
const legendOpen = ref(false);
const routeOpen = ref(false);
const settingsOpen = ref(false);
const downloadsOpen = ref(false);
const liveOpen = ref(false);
const floorMenuOpen = ref(false);
const viewMenuOpen = ref(false);
const replayOpen = ref(false);
const detailCollapsed = ref(false);

// Native Desktop Real-Time Vision Localization State (Tauri 2 IPC only)
const isLocalLiveHost = computed(() => {
  return Boolean(props.adapter.liveBridge) || props.adapter.platform === "desktop-tauri";
});

// Unified download & update check manifest (Web serves `./downloads/*`, Desktop checks official site URL)
const OFFICIAL_SITE_BASE = "https://zzz-blackwater.yysuni.com";

interface DownloadArtifactInfo {
  version: string;
  fileName: string;
  path: string;
  url: string;
  available?: boolean;
  sizeBytes?: number | null;
}

interface DownloadsManifestDoc {
  schemaVersion?: string;
  siteUrl?: string;
  updatedAt?: string;
  desktopExe: DownloadArtifactInfo;
  browserExtension: DownloadArtifactInfo;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

const defaultDownloadsManifest: DownloadsManifestDoc = {
  siteUrl: OFFICIAL_SITE_BASE,
  desktopExe: {
    version: CLIENT_VERSION,
    fileName: `黑水基地-v${CLIENT_VERSION}.exe`,
    path: `./downloads/${encodeURIComponent(`黑水基地-v${CLIENT_VERSION}.exe`)}`,
    url: `${OFFICIAL_SITE_BASE}/downloads/${encodeURIComponent(`黑水基地-v${CLIENT_VERSION}.exe`)}`,
    available: true,
    sizeBytes: null,
  },
  browserExtension: {
    version: CLIENT_VERSION,
    fileName: `blackwater-video-sync-v${CLIENT_VERSION}.zip`,
    path: `./downloads/${encodeURIComponent(`blackwater-video-sync-v${CLIENT_VERSION}.zip`)}`,
    url: `${OFFICIAL_SITE_BASE}/downloads/${encodeURIComponent(`blackwater-video-sync-v${CLIENT_VERSION}.zip`)}`,
    available: true,
    sizeBytes: null,
  },
};

const downloadsManifest = ref<DownloadsManifestDoc>(defaultDownloadsManifest);
const downloadsChecking = ref(false);
const downloadsRemoteChecked = ref(false);
const extensionVersion = ref<string | null>(null);

const latestDesktopVersion = computed(() => downloadsManifest.value.desktopExe?.version || CLIENT_VERSION);
const latestExtensionVersion = computed(() => downloadsManifest.value.browserExtension?.version || CLIENT_VERSION);
const hasNewDesktopExeVersion = computed(() => compareSemver(latestDesktopVersion.value, CLIENT_VERSION) > 0);
const hasNewExtensionVersion = computed(() =>
  Boolean(extensionVersion.value && compareSemver(latestExtensionVersion.value, extensionVersion.value) > 0)
);
const desktopExeFileName = computed(
  () => downloadsManifest.value.desktopExe?.fileName || `黑水基地-v${latestDesktopVersion.value}.exe`
);
const desktopExeLocalUrl = computed(
  () => downloadsManifest.value.desktopExe?.path || `./downloads/${encodeURIComponent(desktopExeFileName.value)}`
);
const desktopExeRemoteUrl = computed(
  () =>
    downloadsManifest.value.desktopExe?.url ||
    `${OFFICIAL_SITE_BASE}/downloads/${encodeURIComponent(desktopExeFileName.value)}`
);
function formatDownloadSize(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}
const desktopExeSizeLabel = computed(() => formatDownloadSize(downloadsManifest.value.desktopExe?.sizeBytes));
const extensionSizeLabel = computed(() => formatDownloadSize(downloadsManifest.value.browserExtension?.sizeBytes));
const extensionFileName = computed(
  () => downloadsManifest.value.browserExtension?.fileName || `blackwater-video-sync-v${latestExtensionVersion.value}.zip`
);
const extensionLocalUrl = computed(
  () => downloadsManifest.value.browserExtension?.path || `./downloads/${encodeURIComponent(extensionFileName.value)}`
);
const extensionRemoteUrl = computed(
  () =>
    downloadsManifest.value.browserExtension?.url ||
    `${OFFICIAL_SITE_BASE}/downloads/${encodeURIComponent(extensionFileName.value)}`
);

async function refreshDownloadsManifest(forceRemote = false): Promise<void> {
  if (downloadsChecking.value && !forceRemote) return;
  downloadsChecking.value = true;
  const targets = isLocalLiveHost.value
    ? [`${OFFICIAL_SITE_BASE}/downloads/latest.json`, "./downloads/latest.json"]
    : ["./downloads/latest.json"];

  let remoteOk = false;
  for (let i = 0; i < targets.length; i++) {
    const url = targets[i];
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) continue;
      const doc = (await resp.json()) as Partial<DownloadsManifestDoc>;
      if (doc && doc.desktopExe && doc.browserExtension) {
        downloadsManifest.value = {
          siteUrl: doc.siteUrl || OFFICIAL_SITE_BASE,
          updatedAt: doc.updatedAt,
          desktopExe: doc.desktopExe,
          browserExtension: doc.browserExtension,
        };
        if (i === 0 && isLocalLiveHost.value) {
          remoteOk = true;
        }
        break;
      }
    } catch {
      // try next source
    }
  }
  downloadsRemoteChecked.value = remoteOk;
  downloadsChecking.value = false;
}

function openDownloadUrl(url: string): void {
  openBilibiliLink(url);
}
const DISCLAIMER_ACK_KEY = "blackwater_desktop_disclaimer_ack_v2";
const showDesktopDisclaimer = ref(false);
const liveConnected = ref(false);
const liveFollowCamera = ref(true);
const followYieldedByDrag = ref(false);
const hasAutoFramedFollow = ref(false);
let followYieldAnchor: { floor: number; sublayerId: string; x: number; z: number } | null = null;
let followYieldedAtMs = 0;
const miniMode = ref(false);
const isPureMiniView = computed(() => miniMode.value);
const isSidePanelEmbed = computed(() => {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("embed") === "sidepanel";
  } catch {
    return false;
  }
});
const liveAutoFloor = ref(true);
const livePreviewOn = ref(false);
const livePreviewUrl = ref<string | null>(null);
const liveWindows = ref<Array<{ hwnd: number; title: string; clientWidth: number; clientHeight: number; isGame: boolean }>>([]);
const liveMonitors = ref<Array<{ id: string; label: string; width: number; height: number }>>([]);
const liveStatus = reactive({
  sessionId: "",
  mapVersion: "v1.0.0",
  running: false,
  runActive: false,
  locateOnly: false,
  runFinished: false,
  runPointCount: 0,
  runStopCount: 0,
  runElapsedSec: 0,
  target: "auto",
  fps: 12,
  previewEnabled: false,
  captureState: "offline",
  captureMessage: "未连接本地定位服务",
  windowTitle: "",
  clientWidth: 0,
  clientHeight: 0,
  calibrated: false,
  ringErrPx: 0,
  latencyMs: 0,
  effectiveFps: 0,
  symChamfer: null as number | null,
  desktopWindow: false,
  alwaysOnTop: false,
});

// Route archive & save-confirmation modal state
const LOCAL_ROUTES_STORAGE_KEY = "blackwater_saved_routes_v1";
const routeTab = ref<"saved" | "videos">("saved");
const savedRoutes = ref<SavedRouteSummary[]>([]);

// Whitelisted tutorial video sync state (Dual-track: Tauri embedded Bilibili window + Browser MV3 extension)
interface TutorialVideoEntry {
  id: string;
  platform: "bilibili" | string;
  bvid: string;
  page?: number;
  url: string;
  title: string;
  subtitle?: string;
  author?: string;
  authorUrl?: string;
  badge?: string;
  durationSec: number;
  floors: Array<1 | 2 | 3>;
  routeId: string;
  timeOffsetMs?: number;
}

const tutorialVideos = ref<TutorialVideoEntry[]>([]);
const activeTutorialVideo = ref<TutorialVideoEntry | null>(null);
const activeTutorialRoute = ref<SavedRouteDoc | null>(null);
const tutorialVideoPlaying = ref(false);
const tutorialVideoTimeSec = ref(0);
const tutorialVideoStatusLabel = ref("就绪 · 打开 B 站视频开始同步");
const tutorialVideoLoadError = ref<string | null>(null);
const tutorialVideoSyncSource = ref<"none" | "embedded" | "extension">("none");
const extensionDetected = ref(false);
const videoFollowCamera = ref(true);
const activeTutorialTimelineIdx = ref<number>(-1);
let lastTutorialYawDeg: number | null = null;
let lastSyncedVideoTimeMs: number | null = null;
const videoAutoFollowPausedByUser = ref(false);
let disconnectDesktopVideoSync: (() => void) | null = null;

const hasEmbeddedVideoBridge = computed(() =>
  Boolean(props.adapter.liveBridge?.openVideoGuideWindow)
);
interface RoutePlayPhase {
  kind: "move" | "stop" | "transition" | "end";
  startSec: number;
  endSec: number;
  segIdx: number;
  ptIdx: number;
  floor: 1 | 2 | 3;
  sublayerId: string;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  toFloor?: 1 | 2 | 3;
  toSublayerId?: string;
  yawDeg: number | null;
  yaw1Deg?: number | null;
  progressMs: number;
  stopId?: string | null;
  calloutText?: string | null;
  banner?: { kind: "loot" | "interact" | "stay" | "combat" | "transition" | "end"; tag: string; title: string; sub: string } | null;
}

const activeSavedRoute = ref<SavedRouteDoc | null>(null);
const highlightedStopId = ref<string | null>(null);
const showSavedStopLabels = ref(false);
const savedTimelineOpen = ref(false);
const selectedTimelineIdx = ref<number | null>(null);
const savedRoutePlaying = ref(false);
const routeFollowing = ref(false);
let routeFollowStartedLive = false;
const routeFollowVisitedStops = new Set<string>();
let routeFollowBannerTimer: number | null = null;
const savedRoutePlaySpeed = ref<number>(1);
const savedRouteTotalSec = ref(0);
const savedRoutePlaySec = ref(0);
const savedRoutePlayFloorLabel = ref("完整路线总览");
const isRoutePlaybackBarActive = computed(() =>
  Boolean(activeSavedRoute.value && (savedRoutePlaying.value || savedRoutePlaySec.value > 0.01))
);
const savedRouteBanner = ref<{ kind: "loot" | "interact" | "stay" | "combat" | "transition" | "end"; tag: string; title: string; sub: string } | null>(null);
let savedRoutePhases: RoutePlayPhase[] = [];
let savedRouteRafId: number | null = null;
let savedRouteLastTickTs = 0;

const routeFollowStatusText = computed(() => {
  if (!isLocalLiveHost.value) return "需本地运行实时定位服务";
  if (!liveConnected.value) return "未连接本地定位服务";
  const st = poseState.value?.status;
  if (st === "tracking" && poseState.value?.currentPose) {
    const p = poseState.value.currentPose;
    return `跟跑中 · ${p.floor}F ${sublayerDisplayName(p.sublayerId)}`;
  }
  if (st === "transition") return "跟跑中 · 电梯过渡";
  if (liveStatus.captureState !== "ok") return "跟跑中 · 等待游戏画面";
  return "跟跑中 · 定位中...";
});
const draftRoute = ref<SavedRouteDoc | null>(null);
const saveRouteModalOpen = ref(false);
const saveRouteTitle = ref("");
const saveRouteDesc = ref("");
const savingRoute = ref(false);

function formatDurationSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

const miniStatusLabel = computed(() => {
  if (!liveConnected.value) return "离线";
  if (!liveStatus.running) return "已暂停";
  const st = poseState.value?.status;
  if (st === "tracking" && poseState.value?.currentPose) {
    return `${poseState.value.currentPose.floor}F · ${sublayerDisplayName(poseState.value.currentPose.sublayerId)}`;
  }
  if (st === "transition") return "电梯过渡";
  if (liveStatus.captureState !== "ok") return "等待游戏";
  return "重定位中";
});

const liveTargetLabel = computed(() => {
  const t = liveStatus.target;
  if (!t || t === "auto") return "自动匹配《绝区零》";
  const win = liveWindows.value.find((w) => String(w.hwnd) === t);
  if (win) return `${win.title} (${win.clientWidth}×${win.clientHeight})`;
  const mon = liveMonitors.value.find((m) => m.id === t);
  if (mon) return mon.label;
  return t;
});

function acknowledgeDisclaimer(): void {
  showDesktopDisclaimer.value = false;
  try {
    localStorage.setItem(DISCLAIMER_ACK_KEY, "1");
  } catch {
    // ignore
  }
}

function openLiveTargetDropdown(ev: MouseEvent): void {
  const cur = liveStatus.target || "auto";
  const opts: DropdownOption[] = [
    { value: "auto", label: "自动匹配《绝区零》", subTag: "自动", active: cur === "auto" },
    ...liveWindows.value.map((w) => ({
      value: String(w.hwnd),
      label: `${w.title} (${w.clientWidth}×${w.clientHeight})`,
      subTag: w.isGame ? "游戏" : "窗口",
      active: cur === String(w.hwnd),
    })),
    ...liveMonitors.value.map((m) => ({
      value: m.id,
      label: m.label,
      subTag: "全屏",
      active: cur === m.id,
    })),
  ];
  openGlobalDropdown("liveTarget", ev, "list", opts, (val) => {
    onSelectLiveTarget(val);
  });
}
const replayBannerText = ref("纯模拟回放样本（demo-1）· 可导入本地 JSONL");

const liveBadgeClass = computed(() => {
  if (!liveConnected.value || !liveStatus.running) return "badge-gray";
  const st = poseState.value?.status;
  if (st === "tracking") return "badge-emerald";
  if (st === "transition") return "badge-gold";
  return "badge-orange";
});

const livePillLabel = computed(() => {
  if (!liveConnected.value) return "实时定位";
  if (liveStatus.locateOnly) {
    if (!liveStatus.running) return "定位暂停";
    const st = poseState.value?.status;
    if (st === "tracking" && poseState.value?.currentPose) {
      return `${poseState.value.currentPose.floor}F 定位中`;
    }
    if (st === "transition") return "电梯过渡";
    if (liveStatus.captureState !== "ok") return "等待游戏";
    return "定位中";
  }
  if (!liveStatus.runActive) return "待机";
  if (!liveStatus.running) return "已暂停";
  const st = poseState.value?.status;
  if (st === "tracking" && poseState.value?.currentPose) {
    return `${poseState.value.currentPose.floor}F 记录中`;
  }
  if (st === "transition") return "电梯过渡";
  if (liveStatus.captureState !== "ok") return "等待游戏";
  return "记录中";
});

const liveHeadline = computed(() => {
  if (!liveConnected.value) return "引擎未连接";
  if (liveStatus.locateOnly) {
    if (!liveStatus.running) return "实时定位已暂停";
    const st = poseState.value?.status;
    if (st === "tracking") return "实时定位已锁定（不记录路线）";
    if (st === "transition") return "电梯 / 升降台过渡中";
    if (liveStatus.captureState !== "ok") return "等待游戏窗口";
    return "未检测到小地图 / 重定位中";
  }
  if (!liveStatus.runActive) {
    return liveStatus.runFinished ? "本局记录已结束" : "待机中 · 等待开始";
  }
  if (!liveStatus.running) return "记录已暂停";
  const st = poseState.value?.status;
  if (st === "tracking") return "路线记录已锁定";
  if (st === "transition") return "电梯 / 升降台过渡中";
  if (liveStatus.captureState !== "ok") return "等待游戏窗口";
  return "未检测到小地图 / 重定位中";
});

const livePositionAnalysis = computed(() => {
  const st = poseState.value;
  const p = st?.currentPose ?? st?.lastReliablePose ?? null;
  const layerText = p ? `${p.floor}F · ${sublayerDisplayName(p.sublayerId)}` : "—";
  const confidenceText = st && st.status !== "idle" ? `${(st.confidence * 100).toFixed(0)}%` : "—";
  const coordText = p ? `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}` : "—";
  const yawStr = p && p.yawDeg !== null ? `${Math.round(p.yawDeg)}°` : "—";
  const viewStr = p && p.viewYawDeg !== null ? `${Math.round(p.viewYawDeg)}°` : "—";
  const headingText = p ? `${yawStr} / ${viewStr}` : "—";
  const chamferStr = liveStatus.symChamfer !== null ? liveStatus.symChamfer.toFixed(2) : "—";
  const ringStr = liveStatus.calibrated ? `${liveStatus.ringErrPx.toFixed(2)}px` : "标定中";
  const qualityText = `${chamferStr} · ${ringStr}`;
  const surfaceText = p ? p.surfaceId : "—";

  let nearestZoneText = "";
  let nearestSpotText = "";
  if (p && bundle.value) {
    let bestZoneDist = Number.POSITIVE_INFINITY;
    let bestZoneName = "";
    for (const lb of bundle.value.features.labels ?? []) {
      if (lb.floor !== p.floor) continue;
      const d = Math.hypot(lb.position.x - p.x, lb.position.z - p.z);
      if (d < bestZoneDist) {
        bestZoneDist = d;
        bestZoneName = lb.name;
      }
    }
    if (bestZoneName && Number.isFinite(bestZoneDist)) {
      nearestZoneText = `${bestZoneName} (${bestZoneDist.toFixed(1)}u)`;
    }

    let bestSpotDist = Number.POSITIVE_INFINITY;
    let bestSpotName = "";
    for (const tf of bundle.value.features.tacticalFeatures ?? []) {
      if (tf.floor !== p.floor) continue;
      const d = Math.hypot(tf.position.x - p.x, tf.position.z - p.z);
      if (d < bestSpotDist) {
        bestSpotDist = d;
        bestSpotName = tf.name;
      }
    }
    for (const it of bundle.value.features.lootItems ?? []) {
      if (it.floor !== p.floor) continue;
      const d = Math.hypot(it.position.x - p.x, it.position.z - p.z);
      if (d < bestSpotDist) {
        bestSpotDist = d;
        bestSpotName = it.roomName ? `${it.roomName}·${it.lootTypeName}` : it.lootTypeName;
      }
    }
    if (bestSpotName && Number.isFinite(bestSpotDist)) {
      nearestSpotText = `${bestSpotName} (${bestSpotDist.toFixed(1)}u)`;
    }
  }

  return {
    layerText,
    confidenceText,
    coordText,
    headingText,
    qualityText,
    surfaceText,
    nearestZoneText,
    nearestSpotText,
  };
});

const liveCardTone = computed(() => {
  if (!liveConnected.value || !liveStatus.running) return "tone-muted";
  if (poseState.value?.status === "tracking") return "tone-ok";
  if (poseState.value?.status === "transition") return "tone-warn";
  return "tone-wait";
});

const livePoseStatusLabel = computed(() => {
  const st = poseState.value?.status ?? "idle";
  if (st === "tracking") return "追踪锁定";
  if (st === "transition") return "梯井过渡";
  if (st === "uncertain") return "弱信号";
  if (st === "lost") return "暂离地图";
  if (st === "stale") return "已断开";
  return "待机";
});

interface DropdownOption {
  value: string;
  label: string;
  subTag?: string;
  active: boolean;
}
interface GlobalDropdownState {
  key: string;
  variant: "default" | "list" | "compact";
  options: DropdownOption[];
  style: Record<string, string>;
  onSelect: (value: string) => void;
}
const activeDropdown = ref<GlobalDropdownState | null>(null);
const openDropdownKey = computed(() => activeDropdown.value?.key ?? null);

type DisplaySettingKey = "showBase" | "showGrid" | "xrayMode" | "showZoneLabels";
const displaySettingRows: Array<{ key: DisplaySettingKey; label: string; desc?: string }> = [
  { key: "showBase", label: "建筑立体底座与体块" },
  { key: "showGrid", label: "工程网格与地面水印" },
  { key: "xrayMode", label: "建筑半透明透视" },
  { key: "showZoneLabels", label: "区域名称标注" },
];

function closeGlobalDropdown(): void {
  activeDropdown.value = null;
}

function openGlobalDropdown(
  key: string,
  ev: MouseEvent,
  variant: "default" | "list" | "compact",
  options: DropdownOption[],
  onSelect: (value: string) => void
): void {
  if (activeDropdown.value?.key === key) {
    activeDropdown.value = null;
    return;
  }
  const trigger = ev.currentTarget as HTMLElement | null;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  const gap = 6;
  const margin = 12;
  const maxListH = variant === "list" ? 240 : 180;
  const estHeight = Math.min(maxListH, options.length * 38 + 14);
  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;

  const width = Math.max(rect.width, variant === "compact" ? 74 : 112);
  let left = rect.right - width;
  if (left < margin) left = margin;
  if (left + width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - margin - width);
  }

  const style: Record<string, string> = {
    left: `${Math.round(left)}px`,
    width: `${Math.round(width)}px`,
  };
  if (openUp) {
    style.bottom = `${Math.round(window.innerHeight - rect.top + gap)}px`;
    style.maxHeight = `${Math.max(96, Math.min(maxListH, Math.floor(spaceAbove - gap)))}px`;
  } else {
    style.top = `${Math.round(rect.bottom + gap)}px`;
    style.maxHeight = `${Math.max(96, Math.min(maxListH, Math.floor(spaceBelow - gap)))}px`;
  }

  activeDropdown.value = { key, variant, options, style, onSelect };
}

function chooseGlobalDropdownOption(val: string): void {
  const cur = activeDropdown.value;
  if (!cur) return;
  activeDropdown.value = null;
  cur.onSelect(val);
}

function openReplaySpeedDropdown(ev: MouseEvent): void {
  openGlobalDropdown(
    "replaySpeed",
    ev,
    "compact",
    [0.5, 1, 2].map((sp) => ({
      value: String(sp),
      label: `${sp}x`,
      active: replaySpeed.value === sp,
    })),
    (val) => {
      replaySpeed.value = Number(val);
    }
  );
}

function setDisplaySetting(key: DisplaySettingKey, value: boolean): void {
  viewOpts[key] = value;
  syncOptions();
}

function setDevMode(value: boolean): void {
  devMode.value = value;
}

const cameraModeOptions: Array<{ id: CameraMode; label: string; short: string; tag: string }> = [
  { id: "diorama", label: "沙盘模式", short: "沙盘", tag: "3D" },
  { id: "tactical", label: "战术俯视", short: "战术", tag: "TOP" },
  { id: "free", label: "自由立体", short: "自由", tag: "360°" },
];
const activeCameraModeLabel = computed(() => {
  return cameraModeOptions.find((m) => m.id === cameraMode.value)?.short ?? "沙盘";
});

// Filters using exact pixel-identical 3D map icon assets
const tacticalFilterList: Array<{ key: TacticalCategory; label: string; iconKey: MarkerIconKey }> = [
  { key: "power_switch", label: "总控电闸", iconKey: "power_switch" },
  { key: "keycard", label: "门禁房卡", iconKey: "keycard" },
  { key: "extraction", label: "撤离锚点", iconKey: "extraction" },
  { key: "event_pillar", label: "事件信标", iconKey: "event_pillar" },
  { key: "laser", label: "激光屏障", iconKey: "laser" },
  { key: "boss", label: "Boss", iconKey: "boss" },
];

// Default to clean game-like density: only essential landmarks shown; Bosses & 167 loot items toggleable on demand
const tacticalFilters = reactive<Record<string, boolean>>({
  boss: false,
  keycard: true,
  power_switch: true,
  event_pillar: true,
  extraction: true,
  laser: true,
});

const lootTypeDefs: Array<{ key: string; name: string; color: string; iconKey: MarkerIconKey }> = [
  { key: "elec_safe", name: "电子保险箱", color: "#ffa224", iconKey: "loot_0" },
  { key: "mech_safe", name: "机械保险箱", color: "#f03e22", iconKey: "loot_1" },
  { key: "data_case", name: "数据机箱", color: "#ebedf0", iconKey: "loot_2" },
  { key: "storage_rack", name: "存盘机柜", color: "#b8bcc4", iconKey: "loot_3" },
];
const lootFilters = reactive<boolean[]>([false, false, false, false]);

const activeMarkerPreset = computed<"none" | "clean" | "tactical" | "loot" | "custom">(() => {
  const allLoot = lootFilters.every(Boolean);
  const noLoot = lootFilters.every((x) => !x);
  const noTactical = Object.values(tacticalFilters).every((x) => !x);
  if (
    noLoot &&
    noTactical &&
    !showElevatorPins.value &&
    !viewOpts.showGateLights &&
    !viewOpts.showRedRooms &&
    !viewOpts.showZoneLabels
  ) {
    return "none";
  }
  if (
    noLoot &&
    !tacticalFilters.boss &&
    tacticalFilters.keycard &&
    tacticalFilters.power_switch &&
    tacticalFilters.event_pillar &&
    tacticalFilters.extraction &&
    !showElevatorPins.value &&
    !viewOpts.showGateLights
  ) {
    return "clean";
  }
  if (
    noLoot &&
    tacticalFilters.boss &&
    tacticalFilters.keycard &&
    tacticalFilters.power_switch &&
    tacticalFilters.event_pillar &&
    tacticalFilters.extraction
  ) {
    return "tactical";
  }
  if (allLoot) return "loot";
  return "custom";
});

function applyMarkerPreset(preset: "none" | "clean" | "tactical" | "loot"): void {
  if (preset === "none") {
    for (const k of Object.keys(tacticalFilters)) tacticalFilters[k] = false;
    for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = false;
    showElevatorPins.value = false;
    viewOpts.showLasers = false;
    viewOpts.showGateLights = false;
    viewOpts.showRedRooms = false;
    viewOpts.showZoneLabels = false;
    viewOpts.showUnverifiedArcs = true;
    syncOptions();
    updateProjectedPins();
    return;
  }
  viewOpts.showGateLights = preset !== "clean";
  viewOpts.showRedRooms = true;
  viewOpts.showZoneLabels = true;
  if (preset === "clean") {
    tacticalFilters.boss = false;
    tacticalFilters.keycard = true;
    tacticalFilters.power_switch = true;
    tacticalFilters.event_pillar = true;
    tacticalFilters.extraction = true;
    tacticalFilters.laser = true;
    for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = false;
    showElevatorPins.value = false;
  } else if (preset === "tactical") {
    for (const k of Object.keys(tacticalFilters)) tacticalFilters[k] = true;
    for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = false;
    showElevatorPins.value = true;
  } else {
    tacticalFilters.boss = false;
    tacticalFilters.keycard = true;
    tacticalFilters.power_switch = true;
    tacticalFilters.event_pillar = false;
    tacticalFilters.extraction = true;
    tacticalFilters.laser = true;
    for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = true;
    showElevatorPins.value = false;
  }
  viewOpts.showLasers = Boolean(tacticalFilters.laser);
  syncOptions();
  updateProjectedPins();
}

function toggleElevatorPins(): void {
  showElevatorPins.value = !showElevatorPins.value;
  updateProjectedPins();
}

// Detail Card
interface DetailCard {
  id: string;
  badge: string;
  color: string;
  fgColor: string;
  iconKey: MarkerIconKey;
  title: string;
  subtitle: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  pos: Vec3;
  source: string;
  verification: string;
  note?: string;
  compactHint?: string;
  previewImg?: string;
  link?: MapLink;
  trackableId?: string;
}

const MARKER_PREVIEW_IMAGES: Partial<Record<MarkerIconKey, string>> = {
  loot_0: "./previews/elec-safe.jpg",
  loot_1: "./previews/mech-safe.jpg",
  loot_2: "./previews/data-case.jpg",
  loot_3: "./previews/storage-rack.jpg",
  event_pillar: "./previews/event-pillar.jpg",
};
const detailCard = ref<DetailCard | null>(null);
const selectedId = ref<string | null>(null);

// Local-only progress checklist
const LOCAL_STORAGE_KEY = "bw_local_checked_v1";
const localCheckedIds = reactive(new Set<string>());
try {
  const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (saved) (JSON.parse(saved) as string[]).forEach((id) => localCheckedIds.add(id));
} catch {
  // ignore storage errors
}

// Replay state (Developer Mode)
const replayEvents = ref<unknown[]>([]);
const replayIdx = ref(-1);
const replayPlaying = ref(false);
const replaySpeed = ref(1);
const poseState = ref<PoseSessionState | null>(null);

const currentReplaySeq = computed(() => {
  const ev = replayEvents.value[replayIdx.value] as { seq?: number } | undefined;
  return ev?.seq ?? "—";
});

// Lookup map from marker ID -> DetailCard for instant native 3D sprite picking
const markerCardMap = new Map<string, DetailCard>();

/**
 * Syncs all visible tactical, elevator, and resource icons directly into ThreeMapEngine as native 3D WebGL Sprites.
 * Zero clustering (every resource renders at its exact 3D coordinate), natural 3D overlap, zero floating text until clicked.
 */
function updateProjectedPins(): void {
  markerCardMap.clear();
  if (!bundle.value || !engine) return;

  const items: MapMarkerItem[] = [];

  // 1. Tactical features
  for (const tf of bundle.value.features.tacticalFeatures) {
    if (tf.category === "laser") {
      markerCardMap.set(tf.id, tacticalToCard(tf));
      continue;
    }
    if (tf.geometryType !== "point") continue;
    if (!tacticalFilters[tf.category]) continue;
    const card = tacticalToCard(tf);
    let iconKey: MarkerIconKey = "event_pillar";
    if (tf.category === "boss") {
      iconKey =
        tf.meta.drop === "none"
          ? "boss_nofrag"
          : tf.meta.position === "lower_layer"
          ? "boss_lower"
          : "boss";
    } else if (tf.category === "keycard") iconKey = "keycard";
    else if (tf.category === "power_switch") iconKey = "power_switch";
    else if (tf.category === "extraction") iconKey = "extraction";

    items.push({
      id: tf.id,
      iconKey,
      floor: tf.floor,
      sublayerId: tf.sublayerId,
      pos: tf.position,
      label: tf.name,
      checked: localCheckedIds.has(tf.id),
    });
    markerCardMap.set(tf.id, card);
  }

  // 2. Optional elevator icon badges
  if (showElevatorPins.value) {
    for (const lk of bundle.value.links.links) {
      if (lk.kind === "unverified_arc") continue;
      const card = linkToCard(lk);
      items.push({
        id: lk.id,
        iconKey: "elevator",
        floor: lk.from.floor,
        sublayerId: lk.from.sublayerId,
        pos: lk.from.position,
        label: lk.name,
      });
      markerCardMap.set(lk.id, card);
    }
  }

  // 3. Resource / loot items (directly driven by persisted features.json)
  for (const it of bundle.value.features.lootItems) {
    if (!lootFilters[it.lootType]) continue;
    const def = lootTypeDefs[it.lootType] ?? lootTypeDefs[0];
    const iconKey = (`loot_${Math.min(3, Math.max(0, it.lootType))}`) as MarkerIconKey;
    const card: DetailCard = {
      id: it.id,
      badge: it.lootTypeName,
      color: def.color,
      fgColor: "#111111",
      iconKey,
      title: it.lootTypeName,
      subtitle: `${it.floor}F`,
      floor: it.floor,
      sublayerId: it.sublayerId,
      surfaceId: it.surfaceId,
      pos: it.position,
      source: it.source,
      verification: it.verification,
      compactHint: "实际刷新以本局为准",
      previewImg: MARKER_PREVIEW_IMAGES[iconKey],
      trackableId: it.id,
    };
    items.push({
      id: it.id,
      iconKey,
      floor: it.floor,
      sublayerId: it.sublayerId,
      surfaceId: it.surfaceId,
      pos: it.position,
      label: it.lootTypeName,
      checked: localCheckedIds.has(it.id),
    });
    markerCardMap.set(it.id, card);
  }

  engine.setMarkers(items);
}

function selectMarkerById(markerId: string): void {
  const card = markerCardMap.get(markerId);
  if (!card) return;
  selectedId.value = markerId;
  detailCard.value = card;
  detailCollapsed.value = false;
  closeTransientPopovers();
  engine?.setSelectedTarget({
    id: markerId,
    floor: card.floor,
    sublayerId: card.sublayerId,
    pos: card.pos,
    color: 0xe4ec00,
    label: card.title,
  });
}

function focusCurrentDetail(): void {
  if (!detailCard.value) return;
  engine?.focusWorldPoint(detailCard.value.floor, detailCard.value.sublayerId, detailCard.value.pos, 11);
}

const floorRailItems = computed(() => {
  const floors = bundle.value?.geometry.floors ?? [];
  const items: Array<{ floor: 0 | 1 | 2 | 3; code: string; shortName: string; name: string; en: string }> = [
    ...floors
      .slice()
      .sort((a, b) => b.floor - a.floor)
      .map((f) => ({
        floor: f.floor as 1 | 2 | 3,
        code: `${f.floor}F`,
        shortName: f.name,
        name: f.name,
        en: f.enName,
      })),
    { floor: 0, code: "ALL", shortName: "总览", name: "全区总览", en: "FULL COMPLEX OVERVIEW" },
  ];
  return items;
});

const activeFloorMeta = computed(() => {
  const found = floorRailItems.value.find((f) => f.floor === activeFloor.value);
  return found ?? { code: "1F", name: "能源层", en: "ENERGY MODULE FLOOR" };
});

const currentFloorSublayers = computed(() => {
  if (!bundle.value || activeFloor.value === 0) return [];
  return bundle.value.geometry.floors.find((f) => f.floor === activeFloor.value)?.sublayers ?? [];
});

const activeSublayerBadge = computed(() => {
  if (activeFloor.value === 0) {
    return viewOpts.stackOverview ? "叠层" : "";
  }
  if (!activeSublayer.value) return "";
  return sublayerDisplayName(activeSublayer.value);
});

const anyLootVisible = computed(() => lootFilters.some(Boolean));

function sublayerDisplayName(subId: string): string {
  if (!bundle.value) return subId;
  for (const f of bundle.value.geometry.floors) {
    const s = f.sublayers.find((x) => x.id === subId);
    if (s) return s.name;
  }
  return subId;
}

const copiedDetailId = ref(false);
let copiedDetailIdTimer: number | null = null;

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

async function copyDetailId(): Promise<void> {
  const id = detailCard.value?.id;
  if (!id) return;
  const ok = await copyTextToClipboard(id);
  if (ok) {
    copiedDetailId.value = true;
    if (copiedDetailIdTimer !== null) window.clearTimeout(copiedDetailIdTimer);
    copiedDetailIdTimer = window.setTimeout(() => {
      copiedDetailId.value = false;
      copiedDetailIdTimer = null;
    }, 1400);
  }
}

// Developer-only quick pose capture & batch copy bar
const devRecordedPoses = ref<string[]>([]);
const copiedDevPose = ref(false);
const copiedDevBatch = ref(false);
let copiedDevPoseTimer: number | null = null;
let copiedDevBatchTimer: number | null = null;

const devActivePoseSource = computed(() => {
  const livePose = poseState.value?.currentPose ?? poseState.value?.lastReliablePose;
  if (livePose) {
    return {
      floor: livePose.floor,
      sublayerId: livePose.sublayerId,
      surfaceId: livePose.surfaceId,
      x: livePose.x,
      y: livePose.y,
      z: livePose.z,
      yawDeg: livePose.yawDeg,
    };
  }
  if (detailCard.value) {
    return {
      floor: detailCard.value.floor,
      sublayerId: detailCard.value.sublayerId,
      surfaceId: detailCard.value.surfaceId,
      x: detailCard.value.pos.x,
      y: detailCard.value.pos.y,
      z: detailCard.value.pos.z,
      yawDeg: undefined,
    };
  }
  return null;
});

const devCurrentPoseText = computed(() => {
  const p = devActivePoseSource.value;
  if (!p) return "";
  const surfPart = p.surfaceId ? ` [${p.surfaceId}]` : "";
  const yawPart = typeof p.yawDeg === "number" && Number.isFinite(p.yawDeg) ? ` yaw=${p.yawDeg.toFixed(0)}°` : "";
  return `${p.floor}F ${p.sublayerId} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})${yawPart}${surfPart}`;
});

const devCurrentPoseShort = computed(() => {
  const p = devActivePoseSource.value;
  if (!p) return "";
  return `${p.floor}F ${p.sublayerId} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
});

async function copyCurrentDevPose(): Promise<void> {
  const line = devCurrentPoseText.value;
  if (!line) return;
  if (await copyTextToClipboard(line)) {
    copiedDevPose.value = true;
    if (copiedDevPoseTimer !== null) window.clearTimeout(copiedDevPoseTimer);
    copiedDevPoseTimer = window.setTimeout(() => {
      copiedDevPose.value = false;
      copiedDevPoseTimer = null;
    }, 1400);
  }
}

function appendDevPoseToBatch(): void {
  const line = devCurrentPoseText.value;
  if (!line) return;
  devRecordedPoses.value.push(`${devRecordedPoses.value.length + 1}. ${line}`);
}

async function copyAllDevPoses(): Promise<void> {
  if (devRecordedPoses.value.length === 0) return;
  if (await copyTextToClipboard(devRecordedPoses.value.join("\n"))) {
    copiedDevBatch.value = true;
    if (copiedDevBatchTimer !== null) window.clearTimeout(copiedDevBatchTimer);
    copiedDevBatchTimer = window.setTimeout(() => {
      copiedDevBatch.value = false;
      copiedDevBatchTimer = null;
    }, 1600);
  }
}

function clearDevRecordedPoses(): void {
  devRecordedPoses.value = [];
}

function isVisibleInCurrentSlice(floor: number, sublayerId: string): boolean {
  if (activeFloor.value === 0) return true;
  if (activeFloor.value !== floor) return false;
  return activeSublayer.value === null || activeSublayer.value === sublayerId;
}

const tacticalCounts = computed(() => {
  const out: Record<string, number> = {};
  if (!bundle.value) return out;
  for (const tf of bundle.value.features.tacticalFeatures) {
    if (tf.geometryType !== "point") continue;
    if (!isVisibleInCurrentSlice(tf.floor, tf.sublayerId)) continue;
    out[tf.category] = (out[tf.category] ?? 0) + 1;
  }
  return out;
});

const lootCounts = computed(() => {
  const out = [0, 0, 0, 0];
  if (!bundle.value) return out;
  for (const it of bundle.value.features.lootItems) {
    if (!isVisibleInCurrentSlice(it.floor, it.sublayerId)) continue;
    out[it.lootType] = (out[it.lootType] ?? 0) + 1;
  }
  return out;
});

function tacticalToCard(tf: MapBundle["features"]["tacticalFeatures"][number]): DetailCard {
  let color = "#ffd326";
  let fgColor = "#111111";
  let badge = "战术目标";
  let iconKey: MarkerIconKey = "event_pillar";
  if (tf.category === "boss") {
    const isNoFrag = tf.meta.drop === "none";
    const isLower = tf.meta.position === "lower_layer";
    color = isNoFrag ? "#28d8f0" : "#ff245c";
    fgColor = isNoFrag ? "#0b141a" : "#ffffff";
    badge = isNoFrag ? "无碎片 Boss" : isLower ? "Boss（下层）" : "Boss";
    iconKey = isNoFrag ? "boss_nofrag" : isLower ? "boss_lower" : "boss";
  } else if (tf.category === "keycard") {
    color = "#ffd028";
    fgColor = "#121316";
    badge = "门禁 / 房卡";
    iconKey = "keycard";
  } else if (tf.category === "power_switch") {
    color = "#ffd632";
    fgColor = "#121316";
    badge = "总控电闸";
    iconKey = "power_switch";
  } else if (tf.category === "event_pillar") {
    color = "#e6e8ec";
    fgColor = "#121316";
    badge = "事件信标";
    iconKey = "event_pillar";
  } else if (tf.category === "extraction") {
    color = "#5cf048";
    fgColor = "#0d1a0d";
    badge = "撤离锚点";
    iconKey = "extraction";
  } else if (tf.category === "laser") {
    color = "#ff2446";
    fgColor = "#ffffff";
    badge = "激光屏障";
    iconKey = "laser";
  } else if (tf.category === "red_room") {
    color = "#ad3d40";
    fgColor = "#ffffff";
    badge = "门禁红房";
    iconKey = "keycard";
  }
  return {
    id: tf.id,
    badge,
    color,
    fgColor,
    iconKey,
    title: tf.name,
    subtitle: `${tf.floor}F · ${sublayerDisplayName(tf.sublayerId)}`,
    floor: tf.floor,
    sublayerId: tf.sublayerId,
    surfaceId: tf.surfaceId,
    pos: tf.position,
    source: tf.source,
    verification: tf.verification,
    note: tf.spawnCondition,
    previewImg: MARKER_PREVIEW_IMAGES[iconKey],
    trackableId: tf.id,
  };
}

function linkToCard(link: MapLink): DetailCard {
  const isArc = link.kind === "unverified_arc";
  return {
    id: link.id,
    badge: isArc
      ? "2F 隧道"
      : link.kind === "cross_floor_elevator"
      ? "跨层电梯"
      : "层内升降 / 电梯",
    color: isArc ? "#565a61" : "#e4ec00",
    fgColor: isArc ? "#ffffff" : "#111111",
    iconKey: "elevator",
    title: link.name,
    subtitle: `${link.from.floor}F ${sublayerDisplayName(link.from.sublayerId)} ↔ ${link.to.floor}F ${sublayerDisplayName(link.to.sublayerId)}`,
    floor: link.from.floor,
    sublayerId: link.from.sublayerId,
    surfaceId: link.from.surfaceId,
    pos: link.from.position,
    source: link.source,
    verification: link.verification,
    note: link.note || (link.condition?.label ?? "点击下方按钮可快速定位该通道两端站口。"),
    link,
  };
}

function selectZoneLabel(lb: MapLabel): void {
  selectedId.value = lb.id;
  detailCollapsed.value = false;
  detailCard.value = {
    id: lb.id,
    badge: "核心战区",
    color: "#e4ec00",
    fgColor: "#111111",
    iconKey: "event_pillar",
    title: lb.name,
    subtitle: `${lb.floor}F · ${sublayerDisplayName(lb.sublayerId)}`,
    floor: lb.floor,
    sublayerId: lb.sublayerId,
    surfaceId: lb.surfaceId,
    pos: lb.position,
    source: "html-model",
    verification: "baseline-html",
    note: "可在右侧将其设为路线起点或终点，快速规划已核验战术路径。",
  };
  engine?.setSelectedTarget({
    id: lb.id,
    floor: lb.floor,
    sublayerId: lb.sublayerId,
    pos: lb.position,
    color: 0xe4ec00,
  });
}

function clearSelection(): void {
  detailCard.value = null;
  selectedId.value = null;
  engine?.setSelectedTarget(null);
}

function closeTransientPopovers(): void {
  legendOpen.value = false;
  settingsOpen.value = false;
  downloadsOpen.value = false;
  liveOpen.value = false;
  floorMenuOpen.value = false;
  viewMenuOpen.value = false;
  closeGlobalDropdown();
}

function toggleFloorMenu(): void {
  floorMenuOpen.value = !floorMenuOpen.value;
  viewMenuOpen.value = false;
  legendOpen.value = false;
  settingsOpen.value = false;
  downloadsOpen.value = false;
  liveOpen.value = false;
  closeGlobalDropdown();
}

function toggleViewMenu(): void {
  viewMenuOpen.value = !viewMenuOpen.value;
  floorMenuOpen.value = false;
  legendOpen.value = false;
  settingsOpen.value = false;
  downloadsOpen.value = false;
  liveOpen.value = false;
  closeGlobalDropdown();
}

function selectFloorFromMenu(f: 0 | 1 | 2 | 3): void {
  if (activeTutorialVideo.value) {
    videoAutoFollowPausedByUser.value = true;
  }
  engine?.setOverviewFloorFilter(null, false);
  selectFloor(f);
  floorMenuOpen.value = false;
}

function selectCameraModeFromMenu(mode: CameraMode): void {
  if (activeTutorialVideo.value) {
    videoAutoFollowPausedByUser.value = true;
  }
  switchCameraMode(mode);
  viewMenuOpen.value = false;
}

function resumeTutorialVideoFollow(): void {
  if (!activeTutorialVideo.value) return;
  videoAutoFollowPausedByUser.value = false;
  const targetMs = lastSyncedVideoTimeMs ?? Math.round(tutorialVideoTimeSec.value * 1000);
  applyTutorialVideoTimeMs(targetMs, true);
}

function togglePanel(which: "route" | "legend" | "settings" | "downloads" | "live"): void {
  const nextRoute = which === "route" ? !routeOpen.value : false;
  const nextLegend = which === "legend" ? !legendOpen.value : false;
  const nextSettings = which === "settings" ? !settingsOpen.value : false;
  const nextDownloads = which === "downloads" ? !downloadsOpen.value : false;
  const nextLive = which === "live" ? !liveOpen.value : false;
  routeOpen.value = nextRoute;
  legendOpen.value = nextLegend;
  settingsOpen.value = nextSettings;
  downloadsOpen.value = nextDownloads;
  liveOpen.value = nextLive;
  floorMenuOpen.value = false;
  viewMenuOpen.value = false;
  closeGlobalDropdown();
  if (nextLive && liveConnected.value) {
    void refreshLiveWindows();
  }
  if (nextDownloads) {
    void refreshDownloadsManifest(true);
    pingVideoSyncExtension();
  }
  if ((nextRoute || nextLegend || nextSettings || nextDownloads || nextLive) && detailCard.value) {
    detailCollapsed.value = true;
  }
}

function triggerFloorToast(f: 0 | 1 | 2 | 3): void {
  const meta = floorRailItems.value.find((item) => item.floor === f);
  if (!meta) return;
  floorToast.value = { code: meta.code, name: meta.name, en: meta.en };
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    floorToast.value = null;
  }, 1500);
}

function selectFloor(f: 0 | 1 | 2 | 3, autoFit = true): void {
  const changed = activeFloor.value !== f;
  activeFloor.value = f;
  activeSublayer.value = null;
  engine?.setFloorAndSublayer(f, null, autoFit);
  fallback2d?.setFloorAndSublayer(f, null);
  updateProjectedPins();
  if (changed && !savedRoutePlaying.value && !activeTutorialVideo.value) triggerFloorToast(f);
}

function selectSublayer(subId: string | null, autoFit = false): void {
  activeSublayer.value = subId;
  engine?.setFloorAndSublayer(activeFloor.value, subId, autoFit);
  fallback2d?.setFloorAndSublayer(activeFloor.value, subId);
  updateProjectedPins();
}

function setStackOverview(stack: boolean): void {
  viewOpts.stackOverview = stack;
  syncOptions();
}

function toggleViewOpt(key: "showRedRooms" | "showGateLights" | "showLinks" | "showUnverifiedArcs" | "showZoneLabels"): void {
  viewOpts[key] = !viewOpts[key];
  syncOptions();
}

function syncOptions(): void {
  engine?.setOptions({ ...viewOpts });
  updateProjectedPins();
}

function switchCameraMode(mode: CameraMode): void {
  cameraMode.value = mode;
  engine?.setCameraMode(mode, true);
}

function setPreset(p: "top" | "oblique" | "side" | "north"): void {
  engine?.setViewPreset(p);
}

function fitView(): void {
  engine?.fitActiveView(false);
}

function zoomBy(factor: number): void {
  engine?.zoomBy(factor);
}

function onZoomSlider(ev: Event): void {
  const val = Number((ev.target as HTMLInputElement).value);
  engine?.setZoom(val);
}

function toggleTacticalFilter(key: string): void {
  tacticalFilters[key] = !tacticalFilters[key];
  if (key === "laser") {
    viewOpts.showLasers = Boolean(tacticalFilters.laser);
    syncOptions();
  }
  updateProjectedPins();
}

function toggleAllTactical(): void {
  const anyOn = Object.values(tacticalFilters).some(Boolean);
  for (const k of Object.keys(tacticalFilters)) tacticalFilters[k] = !anyOn;
  viewOpts.showLasers = Boolean(tacticalFilters.laser);
  syncOptions();
  updateProjectedPins();
}

function toggleLootFilter(idx: number): void {
  lootFilters[idx] = !lootFilters[idx];
  updateProjectedPins();
}

function toggleAllLoot(): void {
  const next = !anyLootVisible.value;
  for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = next;
  updateProjectedPins();
}

function toggleLocalChecked(id: string): void {
  if (localCheckedIds.has(id)) localCheckedIds.delete(id);
  else localCheckedIds.add(id);
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify([...localCheckedIds]));
  } catch {
    // ignore
  }
  updateProjectedPins();
}

function jumpToLinkEndpoint(ep: LinkEndpoint): void {
  selectFloor(ep.floor, false);
  selectSublayer(ep.sublayerId, false);
  engine?.setSelectedTarget({ floor: ep.floor, sublayerId: ep.sublayerId, pos: ep.position, color: 0x35e8ee });
  engine?.focusWorldPoint(ep.floor, ep.sublayerId, ep.position, 13);
}

async function applyLoadedBundle(nextBundle: MapBundle, initialTargetPoi?: string): Promise<void> {
  bundle.value = nextBundle;
  activeVersion.value = nextBundle.manifest.mapVersion;
  poseController = new PoseSessionController(nextBundle);
  poseState.value = poseController.getState();

  engine?.loadBundle(nextBundle);
  fallback2d?.loadBundle(nextBundle);

  const defaultFloor = 1 as const;
  activeFloor.value = defaultFloor;
  activeSublayer.value = null;
  engine?.setFloorAndSublayer(defaultFloor, null, true, true);
  fallback2d?.setFloorAndSublayer(defaultFloor, null);
  updateProjectedPins();

  if (initialTargetPoi) {
    locatePoiById(initialTargetPoi);
  }
}

function locatePoiById(poiId: string): boolean {
  if (!bundle.value) return false;
  const tf = bundle.value.features.tacticalFeatures.find((f) => f.id === poiId);
  if (tf) {
    tacticalFilters[tf.category] = true;
    selectFloor(tf.floor, false);
    selectSublayer(tf.sublayerId, false);
    selectedId.value = tf.id;
    detailCard.value = tacticalToCard(tf);
    detailCollapsed.value = false;
    engine?.setSelectedTarget({
      id: tf.id,
      floor: tf.floor,
      sublayerId: tf.sublayerId,
      pos: tf.position,
      color: 0xe4ec00,
      label: tf.name,
    });
    engine?.focusWorldPoint(tf.floor, tf.sublayerId, tf.position, 12);
    updateProjectedPins();
    return true;
  }
  const it = bundle.value.features.lootItems.find((i) => i.id === poiId || i.gameId === poiId);
  if (it) {
    lootFilters[it.lootType] = true;
    selectFloor(it.floor, false);
    selectSublayer(it.sublayerId, false);
    selectedId.value = it.id;
    const def = lootTypeDefs[it.lootType] ?? lootTypeDefs[0];
    detailCard.value = {
      id: it.id,
      badge: it.lootTypeName,
      color: def.color,
      fgColor: "#111111",
      iconKey: def.iconKey,
      title: it.lootTypeName,
      subtitle: `${it.floor}F`,
      floor: it.floor,
      sublayerId: it.sublayerId,
      surfaceId: it.surfaceId,
      pos: it.position,
      source: it.source,
      verification: it.verification,
      compactHint: "实际刷新以本局为准",
      previewImg: MARKER_PREVIEW_IMAGES[def.iconKey],
      trackableId: it.id,
    };
    detailCollapsed.value = false;
    engine?.setSelectedTarget({
      id: it.id,
      floor: it.floor,
      sublayerId: it.sublayerId,
      pos: it.position,
      color: 0xe4ec00,
      label: it.lootTypeName,
    });
    engine?.focusWorldPoint(it.floor, it.sublayerId, it.position, 12);
    updateProjectedPins();
    return true;
  }
  return false;
}

async function switchVersion(targetVer: string): Promise<void> {
  if (!bundle.value) return;
  stopReplayPlay();
  const outcome = await trySwitchBundleVersion(
    bundle.value,
    targetVer,
    props.adapter.fetchMapBytes,
    props.adapter.sha256Hex
  );
  syncStatusNote.value = outcome.statusNote;
  if (outcome.switched) {
    await applyLoadedBundle(outcome.bundle);
  }
}

// Developer PlayerPose v1 Replay
function toggleReplayPanel(): void {
  replayOpen.value = !replayOpen.value;
}

async function loadDemoReplay(): Promise<void> {
  stopReplayPlay();
  if (activeVersion.value !== "demo-1" && bundle.value) {
    await switchVersion("demo-1");
  }
  const text = await props.adapter.fetchText(`${props.adapter.contractsBaseUrl}/player-pose.demo.jsonl`);
  replayEvents.value = parsePoseJsonl(text);
  replayBannerText.value = "纯模拟回放样本（demo-1）· 不读取游戏进程与屏幕";
  replayOpen.value = true;
  jumpToReplayIndex(0);
}

function triggerJsonlImport(): void {
  jsonlInputRef.value?.click();
}

async function onJsonlFileSelected(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    stopReplayPlay();
    const text = await file.text();
    const parsed = parsePoseJsonl(text);
    if (parsed.length === 0) return;
    const firstVer = (parsed[0] as { mapVersion?: unknown })?.mapVersion;
    if (typeof firstVer === "string" && firstVer !== activeVersion.value && bundle.value) {
      await switchVersion(firstVer);
    }
    replayEvents.value = parsed;
    replayBannerText.value = `本地回放：${file.name} (${parsed.length} 帧)`;
    replayOpen.value = true;
    jumpToReplayIndex(0);
  } catch (err) {
    syncStatusNote.value = `JSONL 导入失败：${String(err)}`;
  }
}

// === Local Real-Time Vision WebSocket Client (127.0.0.1 loopback only) ===
function applyLiveStatusPayload(st: Record<string, unknown> | undefined): void {
  if (!st) return;
  Object.assign(liveStatus, st);
  if (typeof st.previewEnabled === "boolean") {
    livePreviewOn.value = st.previewEnabled;
  }
}

function ingestLivePoseEvent(rawEvent: unknown): void {
  if (!bundle.value || !rawEvent || typeof rawEvent !== "object") return;
  if (!poseController) {
    poseController = new PoseSessionController(bundle.value, liveStatus.locateOnly ? 0 : 20000);
  }
  const evObj = rawEvent as { sessionId?: string; mapVersion?: string };
  if (evObj.mapVersion && evObj.mapVersion !== bundle.value.manifest.mapVersion) {
    return;
  }
  const curSid = poseController.getState().sessionId;
  if (evObj.sessionId && curSid !== null && evObj.sessionId !== curSid) {
    poseController.switchSession(evObj.sessionId);
    hasAutoFramedFollow.value = false;
  }
  const prevStatus = poseController.getState().status;
  const res = poseController.ingest(rawEvent);
  if (!res.accepted) return;
  poseState.value = res.state;

  if (res.state.status === "tracking" && res.state.currentPose) {
    const p = res.state.currentPose;
    // Yield floor & camera control while the player is actively playing a route/video walkthrough,
    // so live localization never fights the playback cursor; once paused, moving in-game resumes live follow automatically.
    const playbackOwnsCamera = savedRoutePlaying.value || (tutorialVideoPlaying.value && !videoAutoFollowPausedByUser.value);
    if (playbackOwnsCamera) {
      followYieldedByDrag.value = true;
      followYieldAnchor = { floor: p.floor, sublayerId: p.sublayerId, x: p.x, z: p.z };
      followYieldedAtMs = performance.now();
    } else {
      const floorChanged =
        liveAutoFloor.value &&
        (routeFollowing.value ? activeFloor.value !== p.floor : activeFloor.value !== 0 && activeFloor.value !== p.floor);
      if (floorChanged) {
        if (routeFollowing.value) engine?.setOverviewFloorFilter(null, false);
        selectFloor(p.floor, false);
      }
      if (routeFollowing.value && activeSavedRoute.value) {
        checkRouteFollowNearbyStop(p.sublayerId, p.x, p.z);
      }
      if (liveFollowCamera.value && followYieldedByDrag.value) {
        if (engine?.isUserInteracting()) {
          // Keep updating anchor while user is actively holding/dragging the camera
          followYieldAnchor = { floor: p.floor, sublayerId: p.sublayerId, x: p.x, z: p.z };
          followYieldedAtMs = performance.now();
        } else if (!followYieldAnchor) {
          followYieldAnchor = { floor: p.floor, sublayerId: p.sublayerId, x: p.x, z: p.z };
        } else if (performance.now() - followYieldedAtMs >= 250) {
          const movedDist = Math.hypot(p.x - followYieldAnchor.x, p.z - followYieldAnchor.z);
          const moved =
            p.floor !== followYieldAnchor.floor ||
            p.sublayerId !== followYieldAnchor.sublayerId ||
            movedDist >= 1.15;
          if (moved) {
            followYieldedByDrag.value = false;
            followYieldAnchor = null;
          }
        }
      }
      if (liveFollowCamera.value && !followYieldedByDrag.value) {
        const needInitialFrame = !hasAutoFramedFollow.value || prevStatus === "transition" || floorChanged;
        if (needInitialFrame) {
          engine?.frameFollowCamera(p.floor, p.sublayerId, { x: p.x, y: p.y, z: p.z }, {
            halfSpanUnits: isPureMiniView.value ? 48 : 72,
            northUp: !hasAutoFramedFollow.value,
            keepZoom: hasAutoFramedFollow.value,
          });
          hasAutoFramedFollow.value = true;
        } else {
          engine?.setFollowTarget(
            p.floor,
            p.sublayerId,
            { x: p.x, y: p.y, z: p.z },
            p.yawDeg ?? p.viewYawDeg
          );
        }
      }
    }
  }
  if (liveStatus.locateOnly) {
    engine?.setPolishedTrail(null);
    const locatePoseState: PoseSessionState = { ...res.state, trailSegments: [] };
    engine?.renderPoseState(locatePoseState);
    fallback2d?.renderPoseState(locatePoseState);
  } else {
    engine?.renderPoseState(res.state);
    fallback2d?.renderPoseState(res.state);
  }
}

function resumeFollowOnPlayer(resetZoom = false): void {
  liveFollowCamera.value = true;
  followYieldedByDrag.value = false;
  followYieldAnchor = null;
  const p = poseState.value?.currentPose ?? poseState.value?.lastReliablePose;
  if (!p) return;
  if (activeFloor.value !== 0 && activeFloor.value !== p.floor) {
    selectFloor(p.floor, false);
  }
  engine?.frameFollowCamera(p.floor, p.sublayerId, { x: p.x, y: p.y, z: p.z }, {
    halfSpanUnits: isPureMiniView.value ? 48 : 72,
    northUp: true,
    keepZoom: !resetZoom && hasAutoFramedFollow.value,
  });
  hasAutoFramedFollow.value = true;
}

function setPureMode(enabled: boolean): void {
  miniMode.value = enabled;
  if (enabled) {
    closeTransientPopovers();
    routeOpen.value = false;
    detailCard.value = null;
    liveFollowCamera.value = true;
    followYieldedByDrag.value = false;
    const p = poseState.value?.currentPose ?? poseState.value?.lastReliablePose;
    if (p) {
      engine?.frameFollowCamera(p.floor, p.sublayerId, { x: p.x, y: p.y, z: p.z }, {
        halfSpanUnits: 48,
        northUp: true,
        keepZoom: true,
      });
      hasAutoFramedFollow.value = true;
    }
  }
}

async function refreshLiveWindows(): Promise<void> {
  if (!props.adapter.liveBridge) return;
  try {
    const data = await props.adapter.liveBridge.listWindows();
    liveWindows.value = data.windows ?? [];
    liveMonitors.value = data.monitors ?? [];
  } catch {
    // ignore when backend is offline
  }
}

async function startLiveLocate(): Promise<void> {
  if (routeFollowing.value) {
    stopSavedRouteFollow(false);
  }
  clearSavedRouteView();
  saveRouteModalOpen.value = false;
  draftRoute.value = null;
  if (bundle.value) {
    poseController = new PoseSessionController(bundle.value, 0);
    poseState.value = poseController.getState();
    engine?.setPolishedTrail(null);
    engine?.renderPoseState(poseState.value);
    fallback2d?.renderPoseState(poseState.value);
  }
  hasAutoFramedFollow.value = false;
  await sendLiveControl("start_locate");
}

async function stopLiveLocate(): Promise<void> {
  await sendLiveControl("stop_locate");
  if (bundle.value) {
    poseController = new PoseSessionController(bundle.value);
    poseState.value = poseController.getState();
  } else {
    poseState.value = null;
  }
  engine?.setPolishedTrail(null);
  engine?.renderPoseState(null);
  fallback2d?.renderPoseState(null);
}

async function startLiveRun(): Promise<void> {
  if (routeFollowing.value) {
    stopSavedRouteFollow(false);
  }
  clearSavedRouteView();
  saveRouteModalOpen.value = false;
  draftRoute.value = null;
  if (bundle.value) {
    poseController = new PoseSessionController(bundle.value);
    poseState.value = poseController.getState();
    engine?.setPolishedTrail(null);
    engine?.renderPoseState(poseState.value);
    fallback2d?.renderPoseState(poseState.value);
  }
  hasAutoFramedFollow.value = false;
  await sendLiveControl("start_run");
}

async function finishLiveRun(): Promise<void> {
  await sendLiveControl("finish_run");
}

function openSaveRoutePrompt(draft: SavedRouteDoc | null): void {
  if (!draft || !draft.segments || draft.segments.length === 0) {
    return;
  }
  draftRoute.value = draft;
  saveRouteTitle.value = draft.title || "黑水基地跑图路线";
  saveRouteDesc.value = draft.description || "";
  saveRouteModalOpen.value = true;
  engine?.setPolishedTrail(null);
  engine?.renderSavedRoute(draft, null);
}

function dismissSaveRouteModal(): void {
  saveRouteModalOpen.value = false;
  if (!activeSavedRoute.value) {
    engine?.renderSavedRoute(null);
  }
}

function loadLocalStoredRoutes(): SavedRouteDoc[] {
  try {
    const raw = localStorage.getItem(LOCAL_ROUTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedRouteDoc[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalStoredRoutes(docs: SavedRouteDoc[]): void {
  try {
    localStorage.setItem(LOCAL_ROUTES_STORAGE_KEY, JSON.stringify(docs));
  } catch {
    // ignore quota errors
  }
}

async function refreshSavedRoutes(): Promise<void> {
  const byId = new Map<string, SavedRouteSummary>();
  if (props.adapter.liveBridge) {
    try {
      const routes = (await props.adapter.liveBridge.listRoutes()) as SavedRouteSummary[];
      for (const r of routes ?? []) {
        byId.set(r.id, r);
      }
    } catch {
      // fall through to static index
    }
  }
  if (byId.size === 0) {
    try {
      const resp = await fetch("./routes/index.json", { cache: "no-store" });
      if (resp.ok) {
        const data = (await resp.json()) as { routes?: SavedRouteSummary[] };
        for (const r of data.routes ?? []) {
          byId.set(r.id, r);
        }
      }
    } catch {
      // ignore
    }
  }
  for (const doc of loadLocalStoredRoutes()) {
    if (!byId.has(doc.id)) {
      byId.set(doc.id, {
        id: doc.id,
        title: doc.title,
        description: doc.description,
        source: doc.source,
        createdAt: doc.createdAt,
        stats: doc.stats,
      });
    }
  }
  savedRoutes.value = Array.from(byId.values());
}

async function confirmSaveRoute(): Promise<void> {
  if (!draftRoute.value || savingRoute.value) return;
  savingRoute.value = true;
  const payloadDoc: SavedRouteDoc = {
    ...draftRoute.value,
    title: saveRouteTitle.value.trim() || draftRoute.value.title || "黑水基地跑图路线",
    description: saveRouteDesc.value.trim(),
  };
  let savedDoc: SavedRouteDoc = payloadDoc;
  let persistedRemote = false;
  if (props.adapter.liveBridge) {
    try {
      const res = (await props.adapter.liveBridge.saveRoute({
        id: payloadDoc.id,
        title: payloadDoc.title,
        description: payloadDoc.description,
        route: payloadDoc,
      })) as SavedRouteDoc | null;
      if (res) {
        savedDoc = res;
        persistedRemote = true;
      }
    } catch {
      // fallback to localStorage
    }
  }
  if (!persistedRemote) {
    const existing = loadLocalStoredRoutes().filter((d) => d.id !== savedDoc.id);
    existing.unshift(savedDoc);
    saveLocalStoredRoutes(existing);
  }
  savingRoute.value = false;
  saveRouteModalOpen.value = false;
  draftRoute.value = null;
  await refreshSavedRoutes();
  showSavedRouteDoc(savedDoc);
  liveOpen.value = false;
  routeTab.value = "saved";
  routeOpen.value = true;
}

function stopSavedRoutePlay(): void {
  savedRoutePlaying.value = false;
  if (savedRouteRafId !== null) {
    cancelAnimationFrame(savedRouteRafId);
    savedRouteRafId = null;
  }
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function buildConstantSpeedRoutePhases(doc: SavedRouteDoc): RoutePlayPhase[] {
  const BASE_WALK_SPEED = 28; // map units / sec at 1x (constant steady pace)
  const TRANSITION_DWELL_SEC = 1.1; // brief clean pause at each elevator / platform transition
  const segs = doc.segments ?? [];
  if (segs.length === 0) return [];

  // Map each stop to its closest vertex (segIdx, ptIdx) ONLY as metadata for timeline jump —
  // NEVER teleport the character off the corridor to raw stop coordinates!
  const stopTriggerMap = new Map<string, string>();
  for (const st of doc.stops ?? []) {
    let bestKey: string | null = null;
    let bestScore = Infinity;
    for (let sIdx = 0; sIdx < segs.length; sIdx++) {
      const seg = segs[sIdx];
      if (!seg || seg.length === 0 || seg[0].sublayerId !== st.sublayerId) continue;
      for (let i = 0; i < seg.length; i++) {
        const p = seg[i];
        const d = Math.hypot(p.x - st.x, p.z - st.z);
        const dt = Math.abs(p.tMs - (st.startMs + st.endMs) * 0.5) / 1000;
        const score = d + dt * 0.4;
        if (score < bestScore) {
          bestScore = score;
          bestKey = `${sIdx}:${i}`;
        }
      }
    }
    if (bestKey && !stopTriggerMap.has(bestKey)) {
      stopTriggerMap.set(bestKey, st.id);
    }
  }

  // Match transitions sequentially to segment boundaries
  const usedTr = new Set<number>();
  const transitions = doc.transitions ?? [];
  const phases: RoutePlayPhase[] = [];
  let cursorSec = 0;

  for (let sIdx = 0; sIdx < segs.length; sIdx++) {
    const seg = segs[sIdx];
    if (!seg || seg.length === 0) continue;

    // Precompute smooth per-vertex yaw tangents so character turns fluidly around curves
    const segEdgeYaws: Array<number | null> = new Array(Math.max(0, seg.length - 1)).fill(null);
    for (let i = 0; i < seg.length - 1; i++) {
      const dx = seg[i + 1].x - seg[i].x;
      const dz = seg[i + 1].z - seg[i].z;
      if (Math.hypot(dx, dz) >= 0.05) {
        segEdgeYaws[i] = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
      }
    }
    const vertexYaws: Array<number | null> = new Array(seg.length).fill(null);
    for (let i = 0; i < seg.length; i++) {
      const prevY = i > 0 ? segEdgeYaws[i - 1] : null;
      const nextY = i < segEdgeYaws.length ? segEdgeYaws[i] : null;
      if (prevY !== null && nextY !== null) {
        const delta = Math.abs(((nextY - prevY + 540) % 360) - 180);
        // Smoothly average incoming & outgoing tangents on normal turns; keep outgoing on sharp >140° hairpins
        vertexYaws[i] = delta > 140 ? nextY : lerpAngleDeg(prevY, nextY, 0.5);
      } else {
        vertexYaws[i] = nextY ?? prevY;
      }
    }

    for (let i = 0; i < seg.length - 1; i++) {
      const p = seg[i];
      const next = seg[i + 1];
      const dx = next.x - p.x;
      const dz = next.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.05) continue;
      const dur = Math.max(0.02, dist / BASE_WALK_SPEED);
      const edgeYaw = segEdgeYaws[i] ?? (((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
      const y0Deg = vertexYaws[i] ?? edgeYaw;
      const y1Deg = vertexYaws[i + 1] ?? edgeYaw;
      const stopId = stopTriggerMap.get(`${sIdx}:${i}`) ?? null;
      phases.push({
        kind: "move",
        startSec: cursorSec,
        endSec: cursorSec + dur,
        segIdx: sIdx,
        ptIdx: i,
        floor: p.floor,
        sublayerId: p.sublayerId,
        x0: p.x,
        y0: p.y,
        z0: p.z,
        x1: next.x,
        y1: next.y,
        z1: next.z,
        yawDeg: y0Deg,
        yaw1Deg: y1Deg,
        progressMs: next.tMs,
        stopId,
        calloutText: null,
        banner: null,
      });
      cursorSec += dur;
    }

    // Check boundary to next segment for elevator / platform transition
    if (sIdx + 1 < segs.length && segs[sIdx + 1].length > 0) {
      const lastP = seg[seg.length - 1];
      const nextP = segs[sIdx + 1][0];
      let matchedTrIdx = -1;
      for (let ti = 0; ti < transitions.length; ti++) {
        if (usedTr.has(ti)) continue;
        const tr = transitions[ti];
        if (tr.fromSublayerId === lastP.sublayerId && tr.toSublayerId === nextP.sublayerId) {
          matchedTrIdx = ti;
          break;
        }
      }
      if (matchedTrIdx >= 0) {
        usedTr.add(matchedTrIdx);
        const tr = transitions[matchedTrIdx];
        const toLabel = `${nextP.floor}F ${sublayerDisplayName(nextP.sublayerId)}`;
        const prevYaw = phases[phases.length - 1]?.yaw1Deg ?? phases[phases.length - 1]?.yawDeg ?? null;
        phases.push({
          kind: "transition",
          startSec: cursorSec,
          endSec: cursorSec + TRANSITION_DWELL_SEC,
          segIdx: sIdx,
          ptIdx: seg.length - 1,
          floor: lastP.floor,
          sublayerId: lastP.sublayerId,
          toFloor: nextP.floor,
          toSublayerId: nextP.sublayerId,
          // Anchor strictly to actual segment endpoints (lastP -> nextP) so zero jump occurs!
          x0: lastP.x,
          y0: lastP.y,
          z0: lastP.z,
          x1: nextP.x,
          y1: nextP.y,
          z1: nextP.z,
          yawDeg: prevYaw,
          progressMs: tr.tMs,
          stopId: null,
          calloutText: null,
          banner: {
            kind: "transition",
            tag: lastP.floor !== nextP.floor ? "跨层" : "换层",
            title: `${tr.name} → ${toLabel}`,
            sub: "",
          },
        });
        cursorSec += TRANSITION_DWELL_SEC;
      }
    }
  }

  // Final arrival marker hold
  const lastSeg = segs[segs.length - 1];
  const endPt = lastSeg?.[lastSeg.length - 1];
  if (endPt) {
    phases.push({
      kind: "end",
      startSec: cursorSec,
      endSec: cursorSec + 1.2,
      segIdx: segs.length - 1,
      ptIdx: lastSeg.length - 1,
      floor: endPt.floor,
      sublayerId: endPt.sublayerId,
      x0: endPt.x,
      y0: endPt.y,
      z0: endPt.z,
      x1: endPt.x,
      y1: endPt.y,
      z1: endPt.z,
      yawDeg: phases[phases.length - 1]?.yawDeg ?? null,
      progressMs: endPt.tMs,
      stopId: null,
      calloutText: null,
      banner: {
        kind: "end",
        tag: "终点",
        title: `${endPt.floor}F ${sublayerDisplayName(endPt.sublayerId)}`,
        sub: "",
      },
    });
  }

  return phases;
}

function applySavedRoutePlaybackSec(sec: number, followCam: boolean): void {
  const doc = activeSavedRoute.value;
  if (!doc || savedRoutePhases.length === 0) return;
  const clamped = Math.max(0, Math.min(savedRouteTotalSec.value, sec));
  savedRoutePlaySec.value = clamped;

  // Locate active phase
  let ph = savedRoutePhases[savedRoutePhases.length - 1];
  for (let i = 0; i < savedRoutePhases.length; i++) {
    if (clamped <= savedRoutePhases[i].endSec) {
      ph = savedRoutePhases[i];
      break;
    }
  }

  const span = Math.max(1e-4, ph.endSec - ph.startSec);
  const f = Math.max(0, Math.min(1, (clamped - ph.startSec) / span));

  let floor = ph.floor;
  let sublayerId = ph.sublayerId;
  let x = ph.x0;
  let y = ph.y0;
  let z = ph.z0;
  let drawFrac = 0;
  let curYawDeg = ph.yawDeg;

  if (ph.kind === "move") {
    x = ph.x0 + (ph.x1 - ph.x0) * f;
    y = ph.y0 + (ph.y1 - ph.y0) * f;
    z = ph.z0 + (ph.z1 - ph.z0) * f;
    drawFrac = f;
    if (ph.yawDeg !== null && ph.yaw1Deg !== null && ph.yaw1Deg !== undefined) {
      curYawDeg = lerpAngleDeg(ph.yawDeg, ph.yaw1Deg, f);
    }
  } else if (ph.kind === "transition" && f >= 0.55 && ph.toFloor && ph.toSublayerId) {
    // Switch floor midway through the elevator pause so user sees entry -> exit cleanly
    floor = ph.toFloor;
    sublayerId = ph.toSublayerId;
    x = ph.x1;
    y = ph.y1;
    z = ph.z1;
  }

  const nextStopId = ph.stopId ?? null;
  if (nextStopId !== highlightedStopId.value) {
    highlightedStopId.value = nextStopId;
    engine?.renderSavedRoute(doc, nextStopId, showSavedStopLabels.value);
  }
  savedRouteBanner.value = null;
  savedRoutePlayFloorLabel.value = ph.banner
    ? ph.banner.title
    : `${floor}F · ${sublayerDisplayName(sublayerId)}`;

  const floorChanged = activeFloor.value !== 0 && activeFloor.value !== floor;
  if (floorChanged) {
    selectFloor(floor, false);
  }
  engine?.setSavedRoutePlaybackCursor({
    floor,
    sublayerId,
    x,
    y,
    z,
    yawDeg: curYawDeg,
    drawSegIdx: ph.segIdx,
    drawPtIdx: ph.ptIdx,
    drawFrac,
    progressMs: ph.progressMs,
    calloutText: ph.calloutText ?? null,
  });

  if (followCam && !engine?.isUserInteracting()) {
    if (floorChanged) {
      engine?.frameFollowCamera(floor, sublayerId, { x, y, z }, {
        halfSpanUnits: 74,
        northUp: false,
        keepZoom: true,
      });
    } else {
      engine?.setFollowTarget(floor, sublayerId, { x, y, z }, curYawDeg);
    }
  }
}

function toggleSavedRoutePlay(): void {
  if (!activeSavedRoute.value || savedRoutePhases.length === 0) return;
  if (routeFollowing.value) {
    stopSavedRouteFollow(false);
  }
  if (savedRoutePlaying.value) {
    stopSavedRoutePlay();
    return;
  }
  if (savedRoutePlaySec.value >= savedRouteTotalSec.value - 0.05) {
    savedRoutePlaySec.value = 0;
  }
  routeOpen.value = false;
  savedRoutePlaying.value = true;
  savedRouteLastTickTs = performance.now();
  applySavedRoutePlaybackSec(savedRoutePlaySec.value, false);

  const firstPh = savedRoutePhases.find((p) => savedRoutePlaySec.value <= p.endSec) ?? savedRoutePhases[0];
  if (firstPh) {
    if (activeFloor.value !== firstPh.floor) {
      engine?.setOverviewFloorFilter(null, false);
      selectFloor(firstPh.floor, false);
    }
    engine?.frameFollowCamera(
      firstPh.floor,
      firstPh.sublayerId,
      { x: firstPh.x0, y: firstPh.y0, z: firstPh.z0 },
      { halfSpanUnits: 74, northUp: false, keepZoom: false }
    );
  }

  const tick = (nowTs: number) => {
    if (!savedRoutePlaying.value || !activeSavedRoute.value) return;
    const dtSec = Math.min(0.1, Math.max(0, (nowTs - savedRouteLastTickTs) / 1000));
    savedRouteLastTickTs = nowTs;
    // Keep dwell pauses readable (don't speed through 1.5s text popups at 4x!)
    const curPh = savedRoutePhases.find((p) => savedRoutePlaySec.value <= p.endSec);
    const effSpeed =
      curPh && curPh.kind !== "move"
        ? Math.min(1.35, Math.max(0.75, Math.sqrt(savedRoutePlaySpeed.value)))
        : savedRoutePlaySpeed.value;
    const nextSec = savedRoutePlaySec.value + dtSec * effSpeed;
    if (nextSec >= savedRouteTotalSec.value) {
      applySavedRoutePlaybackSec(savedRouteTotalSec.value, true);
      stopSavedRoutePlay();
      return;
    }
    applySavedRoutePlaybackSec(nextSec, true);
    savedRouteRafId = requestAnimationFrame(tick);
  };
  savedRouteRafId = requestAnimationFrame(tick);
}

function cycleSavedRouteSpeed(): void {
  const speeds = [0.5, 1, 2, 4];
  const idx = speeds.indexOf(savedRoutePlaySpeed.value);
  savedRoutePlaySpeed.value = speeds[(idx + 1) % speeds.length];
}

function refocusSavedRouteSmartCamera(): void {
  if (!activeSavedRoute.value || savedRoutePhases.length === 0) return;
  const clamped = Math.max(0, Math.min(savedRouteTotalSec.value, savedRoutePlaySec.value));
  const ph = savedRoutePhases.find((p) => clamped <= p.endSec) ?? savedRoutePhases[savedRoutePhases.length - 1];
  const dur = Math.max(0.001, ph.endSec - ph.startSec);
  const f = Math.max(0, Math.min(1, (clamped - ph.startSec) / dur));
  const x = ph.x0 + (ph.x1 - ph.x0) * f;
  const y = ph.y0 + (ph.y1 - ph.y0) * f;
  const z = ph.z0 + (ph.z1 - ph.z0) * f;
  if (activeFloor.value !== ph.floor) {
    engine?.setOverviewFloorFilter(null, false);
    selectFloor(ph.floor, false);
  }
  cameraMode.value = "diorama";
  engine?.frameFollowCamera(ph.floor, ph.sublayerId, { x, y, z }, {
    mode: "diorama",
    halfSpanUnits: 74,
    northUp: false,
    keepZoom: false,
  });
}

function toggleSavedStopLabels(): void {
  showSavedStopLabels.value = !showSavedStopLabels.value;
  if (activeSavedRoute.value) {
    engine?.renderSavedRoute(activeSavedRoute.value, highlightedStopId.value, showSavedStopLabels.value);
  }
}

function resetSavedRoutePlay(): void {
  stopSavedRoutePlay();
  savedRoutePlaySec.value = 0;
  highlightedStopId.value = null;
  savedRouteBanner.value = null;
  savedRoutePlayFloorLabel.value = "完整路线总览";
  if (activeSavedRoute.value) {
    engine?.renderSavedRoute(activeSavedRoute.value, null, showSavedStopLabels.value);
  }
  engine?.setSavedRoutePlaybackCursor(null);
}

function onSavedRouteScrub(ev: Event): void {
  followYieldedByDrag.value = true;
  followYieldAnchor = null;
  followYieldedAtMs = performance.now();
  const val = Number((ev.target as HTMLInputElement).value);
  applySavedRoutePlaybackSec(val, true);
}

function getRouteFloors(doc: SavedRouteDoc): Array<1 | 2 | 3> {
  const set = new Set<1 | 2 | 3>();
  for (const seg of doc.segments ?? []) {
    for (const p of seg) set.add(p.floor);
  }
  if (set.size === 0) {
    for (const f of doc.stats?.floors ?? []) {
      if (f === 1 || f === 2 || f === 3) set.add(f);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

function fitActiveSavedRouteFloors(): void {
  const doc = activeSavedRoute.value;
  if (!doc) return;
  const floors = getRouteFloors(doc);
  if (floors.length > 1) {
    engine?.setOverviewFloorFilter(floors, false);
    selectFloor(0, true);
  } else if (floors.length === 1) {
    engine?.setOverviewFloorFilter(null, false);
    selectFloor(floors[0], true);
  } else {
    engine?.setOverviewFloorFilter(null, false);
    selectFloor(0, true);
  }
}

function checkRouteFollowNearbyStop(sublayerId: string, x: number, z: number): void {
  const doc = activeSavedRoute.value;
  if (!doc || !doc.stops?.length) return;
  let nearest: (typeof doc.stops)[number] | null = null;
  let bestD = 7.5;
  for (const st of doc.stops) {
    if (st.sublayerId !== sublayerId) continue;
    const d = Math.hypot(st.x - x, st.z - z);
    if (d < bestD) {
      bestD = d;
      nearest = st;
    }
  }
  const nextId = nearest ? nearest.id : null;
  if (nextId !== highlightedStopId.value) {
    highlightedStopId.value = nextId;
    engine?.renderSavedRoute(doc, nextId, showSavedStopLabels.value);
  }
  if (nearest && !routeFollowVisitedStops.has(nearest.id)) {
    routeFollowVisitedStops.add(nearest.id);
    const tag =
      nearest.kind === "loot"
        ? "开箱"
        : nearest.kind === "interact"
          ? "机关"
          : nearest.kind === "combat"
            ? "战斗"
            : "停留";
    savedRouteBanner.value = {
      kind: nearest.kind,
      tag,
      title: nearest.label,
      sub: nearest.detail || "",
    };
    if (routeFollowBannerTimer !== null) clearTimeout(routeFollowBannerTimer);
    routeFollowBannerTimer = window.setTimeout(() => {
      savedRouteBanner.value = null;
      routeFollowBannerTimer = null;
    }, 2600);
  }
}

function stopSavedRouteFollow(restoreOverview = true): void {
  if (!routeFollowing.value) return;
  routeFollowing.value = false;
  routeFollowVisitedStops.clear();
  if (routeFollowBannerTimer !== null) {
    clearTimeout(routeFollowBannerTimer);
    routeFollowBannerTimer = null;
  }
  savedRouteBanner.value = null;
  highlightedStopId.value = null;
  if (routeFollowStartedLive) {
    routeFollowStartedLive = false;
    if (liveConnected.value) {
      void sendLiveControl("discard_run");
    }
    engine?.setPolishedTrail(null);
    engine?.renderPoseState(null);
    fallback2d?.renderPoseState(null);
  }
  if (activeSavedRoute.value) {
    engine?.renderSavedRoute(activeSavedRoute.value, null, showSavedStopLabels.value);
    if (restoreOverview) {
      fitActiveSavedRouteFloors();
    }
  }
}

async function toggleSavedRouteFollow(): Promise<void> {
  if (!isLocalLiveHost.value) return;
  if (!activeSavedRoute.value) return;
  if (routeFollowing.value) {
    stopSavedRouteFollow(true);
    return;
  }
  resetSavedRoutePlay();
  routeFollowing.value = true;
  routeFollowVisitedStops.clear();
  savedRouteBanner.value = null;
  liveFollowCamera.value = true;
  liveAutoFloor.value = true;
  followYieldedByDrag.value = false;

  const startPt = activeSavedRoute.value.segments[0]?.[0];
  const curPose = poseState.value?.currentPose;
  const targetFloor = curPose?.floor ?? startPt?.floor ?? 1;
  engine?.setOverviewFloorFilter(null, false);
  selectFloor(targetFloor, false);
  if (curPose) {
    engine?.frameFollowCamera(curPose.floor, curPose.sublayerId, { x: curPose.x, y: curPose.y, z: curPose.z }, {
      halfSpanUnits: 72,
      northUp: false,
      keepZoom: false,
    });
  } else if (startPt) {
    engine?.frameFollowCamera(startPt.floor, startPt.sublayerId, { x: startPt.x, y: startPt.y, z: startPt.z }, {
      halfSpanUnits: 72,
      northUp: false,
      keepZoom: false,
    });
  }

  if (isLocalLiveHost.value) {
    if (!liveConnected.value) {
      connectLiveWs(true);
      return;
    }
    engine?.setPolishedTrail(null);
    if (!liveStatus.running) {
      routeFollowStartedLive = true;
      if (bundle.value) {
        poseController = new PoseSessionController(bundle.value);
        poseState.value = poseController.getState();
        engine?.renderPoseState(poseState.value);
      }
      hasAutoFramedFollow.value = false;
      await sendLiveControl("start_run");
    }
  }
}

function showSavedRouteDoc(doc: SavedRouteDoc): void {
  if (activeTutorialVideo.value) {
    closeTutorialVideo();
  }
  stopSavedRoutePlay();
  stopSavedRouteFollow(false);
  activeSavedRoute.value = doc;
  highlightedStopId.value = null;
  savedTimelineOpen.value = false;
  selectedTimelineIdx.value = null;
  savedRouteBanner.value = null;
  savedRoutePhases = buildConstantSpeedRoutePhases(doc);
  savedRouteTotalSec.value = savedRoutePhases.length > 0 ? savedRoutePhases[savedRoutePhases.length - 1].endSec : 0;
  savedRoutePlaySec.value = 0;
  savedRoutePlayFloorLabel.value = "完整路线总览";
  if (poseState.value && !liveStatus.runActive && !liveStatus.locateOnly) {
    engine?.setPolishedTrail(null);
    engine?.renderPoseState(null);
  }
  // Display ONLY the floors visited by this route together (e.g., 1F + 2F without unused 3F)
  const floors = getRouteFloors(doc);
  if (floors.length > 1) {
    engine?.setOverviewFloorFilter(floors, false);
    activeFloor.value = 0;
    activeSublayer.value = null;
    engine?.setFloorAndSublayer(0, null, true);
    fallback2d?.setFloorAndSublayer(0, null);
  } else if (floors.length === 1) {
    engine?.setOverviewFloorFilter(null, false);
    selectFloor(floors[0], true);
  }
  engine?.renderSavedRoute(doc, null, showSavedStopLabels.value);
  engine?.setSavedRoutePlaybackCursor(null);
}

async function loadAndShowSavedRoute(id: string): Promise<void> {
  const localHit = loadLocalStoredRoutes().find((d) => d.id === id);
  if (props.adapter.liveBridge) {
    try {
      const doc = (await props.adapter.liveBridge.getRoute(id)) as SavedRouteDoc | null;
      if (doc) {
        showSavedRouteDoc(doc);
        return;
      }
    } catch {
      // fall through to static routes
    }
  }
  try {
    const resp = await fetch(`./routes/${id}.json`, { cache: "no-store" });
    if (resp.ok) {
      const doc = (await resp.json()) as SavedRouteDoc;
      showSavedRouteDoc(doc);
      return;
    }
  } catch {
    // fallback to localStorage
  }
  if (localHit) {
    showSavedRouteDoc(localHit);
  }
}

function clearSavedRouteView(): void {
  stopSavedRoutePlay();
  stopSavedRouteFollow(false);
  activeSavedRoute.value = null;
  highlightedStopId.value = null;
  selectedTimelineIdx.value = null;
  savedRouteBanner.value = null;
  savedRoutePhases = [];
  engine?.setOverviewFloorFilter(null, false);
  engine?.setSavedRoutePlaybackCursor(null);
  engine?.renderSavedRoute(null);
}

async function deleteSavedRoute(id: string): Promise<void> {
  if (props.adapter.liveBridge) {
    try {
      await props.adapter.liveBridge.deleteRoute(id);
    } catch {
      // ignore
    }
  }
  saveLocalStoredRoutes(loadLocalStoredRoutes().filter((d) => d.id !== id));
  if (activeSavedRoute.value?.id === id) {
    clearSavedRouteView();
  }
  await refreshSavedRoutes();
}

function exportSavedRouteJson(doc: SavedRouteDoc): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${doc.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function openSavedRoutesTab(): void {
  routeTab.value = "saved";
  void refreshSavedRoutes();
}

async function refreshTutorialVideos(): Promise<void> {
  try {
    const resp = await fetch("./videos/index.json", { cache: "no-store" });
    if (!resp.ok) return;
    const data = (await resp.json()) as { videos?: TutorialVideoEntry[] };
    if (Array.isArray(data.videos)) {
      tutorialVideos.value = data.videos;
    }
  } catch {
    // ignore missing videos index
  }
}

function pingVideoSyncExtension(): void {
  const origin = window.location.origin;
  if (!origin || origin === "null") return;
  window.postMessage({ type: "blackwater-extension-ping" }, origin);
}

function openTutorialVideosTab(): void {
  routeTab.value = "videos";
  void refreshTutorialVideos();
  pingVideoSyncExtension();
}

function fitActiveTutorialRouteFloors(): void {
  const doc = activeTutorialRoute.value;
  if (!doc) return;
  const floors = getRouteFloors(doc);
  if (floors.length > 1) {
    engine?.setOverviewFloorFilter(floors, false);
    activeFloor.value = 0;
    activeSublayer.value = null;
    engine?.setFloorAndSublayer(0, null, true);
    fallback2d?.setFloorAndSublayer(0, null);
  } else if (floors.length === 1) {
    engine?.setOverviewFloorFilter(null, false);
    selectFloor(floors[0], true);
  }
}

function applyTutorialVideoTimeMs(rawVideoMs: number, followCam: boolean): void {
  const vid = activeTutorialVideo.value;
  const doc = activeTutorialRoute.value;
  if (!vid || !doc) return;
  const segs = (doc.segments ?? []).filter((s) => s.length > 0);
  if (segs.length === 0) return;

  const tMs = Math.max(0, rawVideoMs + (vid.timeOffsetMs ?? 0));
  tutorialVideoTimeSec.value = Math.max(0, rawVideoMs / 1000);

  // Highlight nearest timeline entry <= tMs
  const timeline = doc.timeline ?? [];
  let tlIdx = -1;
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].tMs <= tMs + 400) {
      tlIdx = i;
    } else {
      break;
    }
  }
  activeTutorialTimelineIdx.value = tlIdx;

  const firstPt = segs[0][0];
  const lastSeg = segs[segs.length - 1];
  const lastPt = lastSeg[lastSeg.length - 1];

  // Before player enters map in video
  if (tMs < firstPt.tMs) {
    tutorialVideoStatusLabel.value = `进图准备中 · ${formatDurationSec(firstPt.tMs / 1000)} 开始定位`;
    savedRouteBanner.value = null;
    if (highlightedStopId.value !== null) {
      highlightedStopId.value = null;
      engine?.renderSavedRoute(doc, null, showSavedStopLabels.value);
    }
    engine?.setSavedRoutePlaybackCursor({
      floor: firstPt.floor,
      sublayerId: firstPt.sublayerId,
      x: firstPt.x,
      y: firstPt.y,
      z: firstPt.z,
      yawDeg: null,
      drawSegIdx: 0,
      drawPtIdx: 0,
      drawFrac: 0,
      progressMs: firstPt.tMs,
      calloutText: null,
    });
    return;
  }

  let floor: 1 | 2 | 3 = lastPt.floor;
  let sublayerId = lastPt.sublayerId;
  let x = lastPt.x;
  let y = lastPt.y;
  let z = lastPt.z;
  let yawDeg: number | null = lastTutorialYawDeg;
  let drawSegIdx = segs.length - 1;
  let drawPtIdx = lastSeg.length - 1;
  let drawFrac = 1;
  let calloutText: string | null = null;
  let activeStopId: string | null = null;
  let banner: { kind: "loot" | "interact" | "stay" | "combat" | "transition" | "end"; tag: string; title: string; sub: string } | null = null;

  if (tMs >= lastPt.tMs) {
    tutorialVideoStatusLabel.value = `已抵达终点 · ${lastPt.floor}F ${sublayerDisplayName(lastPt.sublayerId)}`;
    banner = {
      kind: "end",
      tag: "终点",
      title: `${lastPt.floor}F ${sublayerDisplayName(lastPt.sublayerId)}`,
      sub: "",
    };
  } else {
    let matched = false;
    for (let sIdx = 0; sIdx < segs.length; sIdx++) {
      const seg = segs[sIdx];
      const segStart = seg[0].tMs;
      const segEnd = seg[seg.length - 1].tMs;

      if (tMs >= segStart && tMs <= segEnd) {
        // Inside segment sIdx
        let ptIdx = seg.length - 1;
        for (let i = 0; i < seg.length - 1; i++) {
          if (tMs <= seg[i + 1].tMs) {
            ptIdx = i;
            break;
          }
        }
        const p0 = seg[ptIdx];
        const p1 = seg[Math.min(seg.length - 1, ptIdx + 1)];
        const span = Math.max(1, p1.tMs - p0.tMs);
        const f = Math.max(0, Math.min(1, (tMs - p0.tMs) / span));
        floor = p0.floor;
        sublayerId = p0.sublayerId;
        x = p0.x + (p1.x - p0.x) * f;
        y = p0.y + (p1.y - p0.y) * f;
        z = p0.z + (p1.z - p0.z) * f;
        const dx = p1.x - p0.x;
        const dz = p1.z - p0.z;
        if (Math.hypot(dx, dz) > 0.05) {
          yawDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          lastTutorialYawDeg = yawDeg;
        }
        drawSegIdx = sIdx;
        drawPtIdx = ptIdx;
        drawFrac = f;
        tutorialVideoStatusLabel.value = `${floor}F · ${sublayerDisplayName(sublayerId)}`;
        matched = true;
        break;
      }

      // Check transition gap between seg[sIdx] and seg[sIdx + 1]
      if (sIdx + 1 < segs.length) {
        const nextSeg = segs[sIdx + 1];
        const nextStart = nextSeg[0].tMs;
        if (tMs > segEnd && tMs < nextStart) {
          const lastP = seg[seg.length - 1];
          const nextP = nextSeg[0];
          const f = Math.max(0, Math.min(1, (tMs - segEnd) / Math.max(1, nextStart - segEnd)));
          const tr = (doc.transitions ?? []).find(
            (t) =>
              t.fromSublayerId === lastP.sublayerId &&
              t.toSublayerId === nextP.sublayerId &&
              t.tMs >= segEnd - 4000 &&
              t.tMs <= nextStart + 4000
          );
          if (f < 0.55) {
            floor = lastP.floor;
            sublayerId = lastP.sublayerId;
            x = tr ? tr.fromPos.x : lastP.x;
            y = tr ? tr.fromPos.y : lastP.y;
            z = tr ? tr.fromPos.z : lastP.z;
            drawSegIdx = sIdx;
            drawPtIdx = seg.length - 1;
            drawFrac = 1;
          } else {
            floor = nextP.floor;
            sublayerId = nextP.sublayerId;
            x = tr ? tr.toPos.x : nextP.x;
            y = tr ? tr.toPos.y : nextP.y;
            z = tr ? tr.toPos.z : nextP.z;
            drawSegIdx = sIdx + 1;
            drawPtIdx = 0;
            drawFrac = 0;
          }
          const toLabel = `${nextP.floor}F ${sublayerDisplayName(nextP.sublayerId)}`;
          const trName = tr?.name ?? "电梯/换层";
          tutorialVideoStatusLabel.value = `${trName} → ${toLabel}`;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      tutorialVideoStatusLabel.value = `${floor}F · ${sublayerDisplayName(sublayerId)}`;
    }
  }

  savedRouteBanner.value = null;

  const shouldFollow = followCam && videoFollowCamera.value && !videoAutoFollowPausedByUser.value;
  const floorChanged = shouldFollow && activeFloor.value !== 0 && activeFloor.value !== floor;
  if (floorChanged) {
    selectFloor(floor, false);
  }
  engine?.setSavedRoutePlaybackCursor({
    floor,
    sublayerId,
    x,
    y,
    z,
    yawDeg,
    drawSegIdx,
    drawPtIdx,
    drawFrac,
    progressMs: tMs,
    calloutText,
  });

  if (shouldFollow && !engine?.isUserInteracting()) {
    if (floorChanged) {
      engine?.frameFollowCamera(floor, sublayerId, { x, y, z }, {
        halfSpanUnits: 74,
        northUp: false,
        keepZoom: true,
      });
    } else {
      engine?.setFollowTarget(floor, sublayerId, { x, y, z }, yawDeg);
    }
  }
}

async function openTutorialVideo(entry: TutorialVideoEntry): Promise<void> {
  stopSavedRoutePlay();
  stopSavedRouteFollow(false);
  activeSavedRoute.value = null;
  highlightedStopId.value = null;
  selectedTimelineIdx.value = null;
  savedRouteBanner.value = null;
  tutorialVideoLoadError.value = null;
  tutorialVideoPlaying.value = false;
  tutorialVideoTimeSec.value = 0;
  activeTutorialTimelineIdx.value = -1;
  lastTutorialYawDeg = null;
  lastSyncedVideoTimeMs = null;
  videoAutoFollowPausedByUser.value = false;
  if (tutorialVideoSyncSource.value === "embedded") {
    void props.adapter.liveBridge?.closeVideoGuideWindow?.();
    tutorialVideoSyncSource.value = "none";
  }

  let doc: SavedRouteDoc | null = null;
  try {
    const resp = await fetch(`./routes/${entry.routeId}.json`, { cache: "no-store" });
    if (resp.ok) {
      doc = (await resp.json()) as SavedRouteDoc;
    }
  } catch {
    doc = null;
  }
  if (!doc) {
    tutorialVideoLoadError.value = "未能加载该视频的预解析轨迹数据";
    return;
  }

  activeTutorialVideo.value = entry;
  activeTutorialRoute.value = doc;
  tutorialVideoStatusLabel.value = hasEmbeddedVideoBridge.value
    ? "就绪 · 点击「内置 B 站看」或浏览器打开"
    : extensionDetected.value
      ? "扩展已就绪 · 去 B 站观看即可自动同步"
      : "就绪 · 可先拖动进度条预览或去 B 站观看";

  if (poseState.value && !liveStatus.runActive && !liveStatus.locateOnly) {
    engine?.setPolishedTrail(null);
    engine?.renderPoseState(null);
  }
  fitActiveTutorialRouteFloors();
  engine?.renderSavedRoute(doc, null, showSavedStopLabels.value);
  applyTutorialVideoTimeMs(0, false);
}

function closeTutorialVideo(): void {
  if (tutorialVideoSyncSource.value === "embedded") {
    void props.adapter.liveBridge?.closeVideoGuideWindow?.();
  }
  tutorialVideoSyncSource.value = "none";
  tutorialVideoPlaying.value = false;
  activeTutorialVideo.value = null;
  activeTutorialRoute.value = null;
  tutorialVideoLoadError.value = null;
  activeTutorialTimelineIdx.value = -1;
  highlightedStopId.value = null;
  savedRouteBanner.value = null;
  engine?.setOverviewFloorFilter(null, false);
  engine?.setSavedRoutePlaybackCursor(null);
  engine?.renderSavedRoute(null);
}

async function openEmbeddedBilibiliWindow(): Promise<void> {
  const vid = activeTutorialVideo.value;
  if (!vid || !props.adapter.liveBridge?.openVideoGuideWindow) return;
  tutorialVideoLoadError.value = null;
  try {
    await props.adapter.liveBridge.openVideoGuideWindow({
      videoId: vid.id,
      bvid: vid.bvid,
      url: vid.url,
      title: vid.title,
    });
    tutorialVideoSyncSource.value = "embedded";
    tutorialVideoStatusLabel.value = "已打开内置 B 站窗口 · 等待播放...";
  } catch (err) {
    tutorialVideoLoadError.value = `打开内置 B 站窗口失败：${String(err)}`;
  }
}

function openBilibiliLink(url: string): void {
  if (props.adapter.liveBridge?.openExternalBilibiliUrl) {
    void props.adapter.liveBridge.openExternalBilibiliUrl(url).catch(() => {
      window.open(url, "_blank", "noopener,noreferrer");
    });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

async function ingestIncomingVideoSync(payload: {
  source: "embedded" | "extension";
  videoId?: string;
  bvid?: string;
  currentTimeMs: number;
  paused?: boolean;
}): Promise<void> {
  if (!Number.isFinite(payload.currentTimeMs)) return;
  // In normal web/desktop mode, never hijack the user away from Saved Routes or free map browsing
  // when a background Bilibili tab is sending extension heartbeats.
  if (
    payload.source === "extension" &&
    !isSidePanelEmbed.value &&
    !activeTutorialVideo.value &&
    !(routeOpen.value && routeTab.value === "videos")
  ) {
    return;
  }
  if (tutorialVideos.value.length === 0) {
    await refreshTutorialVideos();
  }
  const match = tutorialVideos.value.find(
    (v) =>
      (payload.videoId && v.id === payload.videoId) ||
      (payload.bvid && v.bvid.toLowerCase() === payload.bvid.toLowerCase())
  );
  if (match && activeTutorialVideo.value?.id !== match.id) {
    if (!isSidePanelEmbed.value) {
      routeOpen.value = true;
      routeTab.value = "videos";
    }
    await openTutorialVideo(match);
  }
  if (!activeTutorialVideo.value) return;
  const wasPlaying = tutorialVideoPlaying.value;
  const isPlaying = payload.paused === undefined ? true : !payload.paused;
  const prevMs = lastSyncedVideoTimeMs;
  const timeDelta = prevMs === null ? Infinity : Math.abs(payload.currentTimeMs - prevMs);
  const timeMoved = prevMs === null || timeDelta >= 80;
  const justSeeked = prevMs !== null && timeDelta >= 1500;
  const justResumed = !wasPlaying && isPlaying;

  if (justSeeked || justResumed) {
    videoAutoFollowPausedByUser.value = false;
  }

  tutorialVideoSyncSource.value = payload.source;
  tutorialVideoPlaying.value = isPlaying;
  lastSyncedVideoTimeMs = payload.currentTimeMs;

  if (!timeMoved && prevMs !== null) return;
  applyTutorialVideoTimeMs(payload.currentTimeMs, !videoAutoFollowPausedByUser.value);
}

function handleExternalVideoSyncMessage(ev: MessageEvent): void {
  const isSameWindow = ev.source === window && ev.origin === window.location.origin;
  const isExtensionParent =
    isSidePanelEmbed.value &&
    ev.source === window.parent &&
    (ev.origin.startsWith("chrome-extension://") || ev.origin.startsWith("moz-extension://"));
  if (!isSameWindow && !isExtensionParent) return;
  const data = ev.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object") return;
  if (data.type === "blackwater-extension-hello") {
    extensionDetected.value = true;
    if (typeof data.version === "string" && data.version.trim()) {
      extensionVersion.value = data.version.trim();
    }
    return;
  }
  if (data.type === "blackwater-video-sync-disconnected") {
    if (tutorialVideoSyncSource.value === "extension") {
      if (isSidePanelEmbed.value) {
        closeTutorialVideo();
      } else {
        tutorialVideoSyncSource.value = "none";
        tutorialVideoPlaying.value = false;
        tutorialVideoStatusLabel.value = "B 站页面已关闭 · 同步已断开";
      }
    }
    return;
  }
  if (data.type !== "blackwater-video-sync") return;
  extensionDetected.value = true;
  const videoId = typeof data.videoId === "string" ? data.videoId : undefined;
  const bvid = typeof data.bvid === "string" ? data.bvid : undefined;
  const timeMs = typeof data.currentTimeMs === "number" ? data.currentTimeMs : Number.NaN;
  const paused = typeof data.paused === "boolean" ? data.paused : undefined;
  if (!Number.isFinite(timeMs)) return;
  void ingestIncomingVideoSync({
    source: "extension",
    videoId,
    bvid,
    currentTimeMs: timeMs,
    paused,
  });
}

function onClickSavedTimelineItem(item: RouteTimelineEntry, idx: number): void {
  selectedTimelineIdx.value = selectedTimelineIdx.value === idx ? null : idx;
  focusSavedRouteTimelineItem(item);
}

function focusSavedRouteTimelineItem(item: RouteTimelineEntry): void {
  stopSavedRoutePlay();
  if (activeSavedRoute.value && savedRoutePhases.length > 0) {
    let targetPhase: RoutePlayPhase | undefined;
    if (item.id) {
      targetPhase = savedRoutePhases.find((p) => p.stopId === item.id);
      if (!targetPhase) {
        let bestScore = Infinity;
        for (const p of savedRoutePhases) {
          if (p.kind !== "move" || p.sublayerId !== item.sublayerId) continue;
          const score = Math.hypot(p.x0 - item.x, p.z0 - item.z) + Math.abs(p.progressMs - item.tMs) / 2500;
          if (score < bestScore) {
            bestScore = score;
            targetPhase = p;
          }
        }
      }
    } else if (item.kind === "start") {
      targetPhase = savedRoutePhases[0];
    } else if (item.kind === "end") {
      targetPhase = savedRoutePhases[savedRoutePhases.length - 1];
    } else if (item.kind === "transition") {
      targetPhase = savedRoutePhases.find(
        (p) => p.kind === "transition" && Math.abs(p.progressMs - item.tMs) <= 2000
      );
    }
    if (targetPhase) {
      applySavedRoutePlaybackSec(targetPhase.startSec + 0.05, false);
      engine?.frameFollowCamera(
        targetPhase.floor,
        targetPhase.sublayerId,
        { x: targetPhase.x0, y: targetPhase.y0, z: targetPhase.z0 },
        { halfSpanUnits: 36, northUp: false, keepZoom: false }
      );
      return;
    }
  }
  if (activeFloor.value !== 0 && activeFloor.value !== item.floor) {
    selectFloor(item.floor, false);
  }
  engine?.frameFollowCamera(item.floor, item.sublayerId, { x: item.x, y: item.y, z: item.z }, {
    halfSpanUnits: 34,
    northUp: false,
    keepZoom: false,
  });
}

let liveBridgeDisconnect: (() => void) | null = null;

function handleLiveBridgeMessage(msg: {
  type?: string;
  status?: Record<string, unknown>;
  event?: unknown;
  lastEvent?: unknown;
  polished?: PolishedTrailPayload | null;
  draftRoute?: SavedRouteDoc | null;
}): void {
  if (msg.status) applyLiveStatusPayload(msg.status);
  if (msg.type === "pose" && msg.event) {
    ingestLivePoseEvent(msg.event);
  } else if (msg.type === "trail_polished" && msg.polished) {
    if (!routeFollowing.value && !liveStatus.locateOnly) {
      engine?.setPolishedTrail(msg.polished);
    }
  } else if (msg.type === "run_finished") {
    if (routeFollowing.value && routeFollowStartedLive) {
      routeFollowStartedLive = false;
      stopSavedRouteFollow(true);
    } else {
      openSaveRoutePrompt(msg.draftRoute ?? null);
    }
  } else if (msg.type === "hello") {
    if (msg.polished && !routeFollowing.value && !liveStatus.locateOnly) engine?.setPolishedTrail(msg.polished);
    if (msg.lastEvent) ingestLivePoseEvent(msg.lastEvent);
  }
}

async function sendLiveControl(action: string, extra: Record<string, unknown> = {}): Promise<void> {
  if (!props.adapter.liveBridge) return;
  try {
    const res = await props.adapter.liveBridge.control(action, extra);
    if (res) applyLiveStatusPayload(res);
  } catch {
    // ignore
  }
}

function onSelectLiveTarget(target: string): void {
  void sendLiveControl("select_window", { target });
}

function toggleLivePreview(enabled: boolean): void {
  livePreviewOn.value = enabled;
  if (!enabled) livePreviewUrl.value = null;
  void sendLiveControl("set_preview", { enabled });
  syncLivePreviewTimer();
}

function toggleLiveTopmost(enabled: boolean): void {
  liveStatus.alwaysOnTop = enabled;
  void sendLiveControl("set_topmost", { enabled });
}

function syncLivePreviewTimer(): void {
  if (livePreviewTimer !== null) {
    clearInterval(livePreviewTimer);
    livePreviewTimer = null;
  }
  if (liveConnected.value && livePreviewOn.value && liveOpen.value && props.adapter.liveBridge) {
    const bridge = props.adapter.liveBridge;
    const pull = () => {
      void bridge.getDebugRoiDataUrl().then((url) => {
        if (livePreviewOn.value) livePreviewUrl.value = url;
      });
    };
    pull();
    livePreviewTimer = window.setInterval(pull, 550);
  }
}

function disconnectLiveWs(): void {
  if (livePreviewTimer !== null) {
    clearInterval(livePreviewTimer);
    livePreviewTimer = null;
  }
  if (liveBridgeDisconnect) {
    try {
      liveBridgeDisconnect();
    } catch {
      // ignore
    }
    liveBridgeDisconnect = null;
  }
  liveConnected.value = false;
}

function connectLiveWs(manual = false): void {
  if (!props.adapter.liveBridge || typeof window === "undefined") return;
  if (liveConnected.value && !manual) return;
  if (liveBridgeDisconnect) {
    liveBridgeDisconnect();
    liveBridgeDisconnect = null;
  }
  void props.adapter.liveBridge
    .connect((msg) => {
      handleLiveBridgeMessage(msg as Parameters<typeof handleLiveBridgeMessage>[0]);
    })
    .then((disconnect) => {
      liveBridgeDisconnect = disconnect;
      liveConnected.value = true;
      void refreshLiveWindows();
      syncLivePreviewTimer();
    })
    .catch(() => {
      liveConnected.value = false;
    });
}

function jumpToReplayIndex(targetIdx: number): void {
  if (!bundle.value || replayEvents.value.length === 0) return;
  const clamped = Math.max(0, Math.min(replayEvents.value.length - 1, targetIdx));
  poseController = new PoseSessionController(bundle.value);
  for (let i = 0; i <= clamped; i++) {
    poseController.ingest(replayEvents.value[i]);
  }
  replayIdx.value = clamped;
  poseState.value = poseController.getState();

  if (poseState.value.status === "tracking" && poseState.value.currentPose) {
    const p = poseState.value.currentPose;
    if (activeFloor.value !== p.floor) {
      selectFloor(p.floor, true);
    }
  }
  engine?.renderPoseState(poseState.value);
  fallback2d?.renderPoseState(poseState.value);
  drawSimulatedMinimapCrop();
}

function stepReplay(delta: number): void {
  stopReplayPlay();
  jumpToReplayIndex(replayIdx.value + delta);
}

function toggleReplayPlay(): void {
  if (replayPlaying.value) {
    stopReplayPlay();
  } else {
    replayPlaying.value = true;
    const tick = () => {
      if (!replayPlaying.value) return;
      if (replayIdx.value >= replayEvents.value.length - 1) {
        stopReplayPlay();
        return;
      }
      jumpToReplayIndex(replayIdx.value + 1);
      replayTimer = window.setTimeout(tick, Math.round(700 / replaySpeed.value));
    };
    replayTimer = window.setTimeout(tick, Math.round(700 / replaySpeed.value));
  }
}

function stopReplayPlay(): void {
  replayPlaying.value = false;
  if (replayTimer !== null) {
    clearTimeout(replayTimer);
    replayTimer = null;
  }
}

function drawSimulatedMinimapCrop(): void {
  const canvas = minimapCanvasRef.value;
  if (!canvas || !bundle.value || !poseState.value) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, W / 2 - 4, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#191a1c";
  ctx.fillRect(0, 0, W, H);

  const p = poseState.value.currentPose ?? poseState.value.lastReliablePose;
  if (p) {
    const scale = 12;
    const surfs = bundle.value.geometry.surfaces.filter(
      (s) => !s.isBase && s.floor === p.floor && s.sublayerId === p.sublayerId
    );
    for (const s of surfs) {
      ctx.beginPath();
      for (let i = 0; i < s.outer.length; i += 2) {
        const sx = W / 2 + (s.outer[i] - p.x) * scale;
        const sy = H / 2 + (s.outer[i + 1] - p.z) * scale;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fillStyle = "#3a3c40";
      ctx.fill();
      ctx.strokeStyle = "#f0eee9";
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.fillStyle = poseState.value.status === "tracking" ? "#42b7ff" : "#8b95a5";
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    if (p.yawDeg !== null && poseState.value.status === "tracking") {
      const rad = (p.yawDeg * Math.PI) / 180;
      ctx.strokeStyle = "#ffd326";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(W / 2, H / 2);
      ctx.lineTo(W / 2 + Math.sin(rad) * 14, H / 2 - Math.cos(rad) * 14);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.strokeStyle = "#e4ec00";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, W / 2 - 3, 0, Math.PI * 2);
  ctx.stroke();
}

function handleResize(): void {
  isMobile.value = window.innerWidth <= 560;
  closeGlobalDropdown();
  engine?.resize();
  fallback2d?.render();
  updateProjectedPins();
}

function handleKeyDown(e: KeyboardEvent): void {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
    return;
  }
  if (e.code === "Space" && (poseState.value?.currentPose || poseState.value?.lastReliablePose)) {
    e.preventDefault();
    resumeFollowOnPlayer(false);
  }
}

async function handleHashChange(): Promise<void> {
  const parsed = decodeShareUrl(window.location.href);
  if (parsed.mapVersion && parsed.mapVersion !== activeVersion.value) {
    await switchVersion(parsed.mapVersion);
  }
  if (parsed.floor) selectFloor(parsed.floor, !parsed.poi);
  if (parsed.layer) selectSublayer(parsed.layer, false);
  if (parsed.poi) locatePoiById(parsed.poi);
}

onMounted(async () => {
  isMobile.value = window.innerWidth <= 560;
  window.addEventListener("resize", handleResize);
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("hashchange", handleHashChange);

  const stage = stageRef.value!;
  if (ThreeMapEngine.isWebGLAvailable()) {
    engine = new ThreeMapEngine(stage, {
      onCameraChange: (cam) => {
        cameraZoom.value = cam.zoom;
        cameraMode.value = cam.mode;
        compassDeg.value = Math.round((cam.azimuth * 180) / Math.PI);
      },
      onFollowYielded: () => {
        followYieldedByDrag.value = true;
        followYieldedAtMs = performance.now();
        const cur = poseState.value?.currentPose ?? poseState.value?.lastReliablePose;
        followYieldAnchor = cur
          ? { floor: cur.floor, sublayerId: cur.sublayerId, x: cur.x, z: cur.z }
          : null;
      },
      onMarkerPick: (markerId) => selectMarkerById(markerId),
      onGateLightPick: (gate) => {
        selectedId.value = gate.id;
        detailCollapsed.value = false;
        detailCard.value = {
          id: gate.id,
          badge: "闸口灯",
          color: "#35e8ee",
          fgColor: "#0e151d",
          iconKey: "event_pillar",
          title: "闸口灯",
          subtitle: `${gate.floor}F`,
          floor: gate.floor,
          sublayerId: gate.sublayerId,
          pos: gate.pos,
          source: "live-calibration",
          verification: "exact-world-coord",
          compactHint: "通道闸口通行状态指示灯",
          previewImg: "./previews/gate-light.jpg",
        };
        engine?.setSelectedTarget({
          id: gate.id,
          floor: gate.floor,
          sublayerId: gate.sublayerId,
          pos: gate.pos,
          color: 0x35e8ee,
          label: "闸口灯",
        });
      },
      onLabelPick: (label) => selectZoneLabel(label),
      onPerfUpdate: (stats) => {
        Object.assign(perfStats, stats);
      },
      onSurfacePick: (pick) => {
        selectedId.value = pick.surfaceId;
        detailCollapsed.value = false;
        detailCard.value = {
          id: pick.surfaceId,
          badge: "建筑楼层拾取",
          color: "#42b7ff",
          fgColor: "#0e151d",
          iconKey: "elevator",
          title: `${pick.floor}F · ${sublayerDisplayName(pick.sublayerId)}`,
          subtitle: "点击下方按钮可基于该区域规划路线",
          floor: pick.floor,
          sublayerId: pick.sublayerId,
          surfaceId: pick.surfaceId,
          pos: pick.worldPos,
          source: "raycast-pick",
          verification: "exact-world-coord",
        };
        engine?.setSelectedTarget({
          floor: pick.floor,
          sublayerId: pick.sublayerId,
          pos: pick.worldPos,
          color: 0x42b7ff,
        });
      },
      onLinkPick: ({ link }) => {
        selectedId.value = link.id;
        detailCollapsed.value = false;
        detailCard.value = linkToCard(link);
        engine?.setSelectedTarget({
          id: link.id,
          floor: link.from.floor,
          sublayerId: link.from.sublayerId,
          pos: link.from.position,
          color: 0xe4ec00,
          label: link.name,
        });
      },
      onEmptyClick: () => {
        closeTransientPopovers();
      },
    });
  } else {
    using2DFallback.value = true;
    fallback2d = new Canvas2DFallback(stage);
  }

  const shareInit = decodeShareUrl(window.location.href);
  const initialVer = shareInit.mapVersion ?? "v1.0.0";
  const res = await loadVerifiedBundle(initialVer, props.adapter.fetchMapBytes, props.adapter.sha256Hex);
  if (res.ok && res.bundle) {
    await applyLoadedBundle(res.bundle, shareInit.poi);
    if (isSidePanelEmbed.value) {
      applyMarkerPreset("none");
      tacticalFilters.laser = true;
      tacticalFilters.power_switch = true;
      viewOpts.showLasers = true;
      syncOptions();
      updateProjectedPins();
    }
    if (shareInit.floor) selectFloor(shareInit.floor, !shareInit.poi);
    if (shareInit.layer) selectSublayer(shareInit.layer, false);
    if (shareInit.poi) locatePoiById(shareInit.poi);
    engine?.playIntroAnimation();
    void refreshSavedRoutes();
    void refreshTutorialVideos();
    void refreshDownloadsManifest(false);
    window.addEventListener("message", handleExternalVideoSyncMessage);
    if (isSidePanelEmbed.value && window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "blackwater-sidepanel-ready" }, "*");
    }
    pingVideoSyncExtension();
    if (props.adapter.liveBridge?.connectVideoSync) {
      void props.adapter.liveBridge
        .connectVideoSync((ev) => {
          if (ev.type === "closed") {
            if (tutorialVideoSyncSource.value === "embedded") {
              tutorialVideoSyncSource.value = "none";
              tutorialVideoPlaying.value = false;
              tutorialVideoStatusLabel.value = "内置 B 站窗口已关闭";
            }
            return;
          }
          if (ev.type === "sync" && typeof ev.currentTimeMs === "number") {
            void ingestIncomingVideoSync({
              source: "embedded",
              videoId: ev.videoId,
              bvid: ev.bvid,
              currentTimeMs: ev.currentTimeMs,
              paused: ev.paused,
            });
          }
        })
        .then((unsub) => {
          disconnectDesktopVideoSync = unsub;
        })
        .catch(() => {
          // ignore
        });
    }
    if (isLocalLiveHost.value) {
      connectLiveWs(false);
      try {
        if (!localStorage.getItem(DISCLAIMER_ACK_KEY)) {
          showDesktopDisclaimer.value = true;
        }
      } catch {
        // ignore
      }
    }
  } else {
    syncStatusNote.value = `加载失败：${res.error}`;
  }
});

watch([routeOpen, settingsOpen, downloadsOpen, replayOpen, liveOpen], () => {
  closeGlobalDropdown();
  syncLivePreviewTimer();
});

watch(liveFollowCamera, (on) => {
  if (!on) {
    engine?.clearFollowTarget();
    followYieldedByDrag.value = false;
  } else {
    resumeFollowOnPlayer(false);
  }
});

watch(replayOpen, (open) => {
  if (open) setTimeout(drawSimulatedMinimapCrop, 50);
});

onBeforeUnmount(() => {
  stopReplayPlay();
  stopSavedRoutePlay();
  disconnectDesktopVideoSync?.();
  disconnectDesktopVideoSync = null;
  if (routeFollowBannerTimer !== null) clearTimeout(routeFollowBannerTimer);
  disconnectLiveWs();
  if (toastTimer !== null) clearTimeout(toastTimer);
  window.removeEventListener("resize", handleResize);
  window.removeEventListener("keydown", handleKeyDown);
  window.removeEventListener("hashchange", handleHashChange);
  window.removeEventListener("message", handleExternalVideoSyncMessage);
  engine?.dispose();
  fallback2d?.dispose();
});
</script>

<style scoped>
/* === ZZZ INDUSTRIAL DESIGN TOKENS === */
.zzz-app {
  --bg-map: #e3e1de;
  --ui-bg: #171717;
  --ui-card: #272729;
  --ui-card-hover: #323236;
  --ui-stroke: #0b0b0b;
  --ui-rim: rgba(255, 255, 255, 0.1);
  --accent-lime: #e4ec00;
  --accent-gold: #ffd326;
  --accent-cyan: #35e8ee;
  --accent-blue: #42b7ff;
  --accent-red: #b74447;
  --text-main: #f4f3ef;
  --text-muted: #9b9a96;

  position: fixed;
  inset: 0;
  overflow: hidden;
  background: var(--bg-map);
  color: var(--text-main);
  font: 600 13px/1.45 "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  user-select: none;
}

.zzz-app button,
.zzz-app input,
.zzz-app select {
  font-family: inherit;
}

/* Globally hide native browser scrollbars (wheel & touch scrolling still work smoothly) */
.zzz-app,
.zzz-app * {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.zzz-app::-webkit-scrollbar,
.zzz-app *::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

/* Signature ZZZ Decoupled Motion (measured frame-by-frame from in-game 60fps capture):
 * 1) zzz-accent-breathe (1.52s): Continuous Acid-Lime (#92C908) <-> Vivid Yellow (#F7E70A) color flow
 * 2) zzz-key-swell (0.76s, 2:1 sync): Borderless fill-only swell — calm rest -> smooth inhale -> crisp snappy exhale
 *    (black border stays strictly static on the button element, NEVER breathing with the fill!)
 */
@keyframes zzz-accent-breathe {
  0%, 100% {
    background-color: #92c908;
    box-shadow: 0 2px 10px rgba(146, 201, 8, 0.24);
  }
  50% {
    background-color: #f7e70a;
    box-shadow: 0 4px 16px rgba(247, 231, 10, 0.42);
  }
}
@keyframes zzz-key-swell {
  0%, 22% {
    transform: scale(1, 1);
    animation-timing-function: cubic-bezier(0.32, 0.04, 0.48, 1);
  }
  72% {
    transform: scale(1.05, 1.15);
    animation-timing-function: cubic-bezier(0.16, 0.86, 0.32, 1);
  }
  96%, 100% {
    transform: scale(1, 1);
  }
}
@keyframes zzz-rim-breathe {
  0%, 100% {
    border-color: #92c908;
    box-shadow:
      0 0 0 1.8px #92c908,
      0 5px 14px rgba(146, 201, 8, 0.24),
      inset 0 0 0 2.2px #070709;
  }
  50% {
    border-color: #f7e70a;
    box-shadow:
      0 0 0 2px #f7e70a,
      0 6px 20px rgba(247, 231, 10, 0.38),
      inset 0 0 0 2.2px #070709;
  }
}
@keyframes zzz-icon-breathe {
  0%, 100% {
    color: #92c908;
  }
  50% {
    color: #f7e70a;
  }
}

.zzz-stage {
  position: absolute;
  inset: 0;
  touch-action: none;
}

/* === KINETIC FLOOR SWITCH TOAST === */
.zzz-floor-toast {
  position: absolute;
  top: 76px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 16;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 7px 16px 7px 8px;
  border-radius: 999px;
  background: #141416;
  border: 2.5px solid #0a0a0c;
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.34);
  pointer-events: none;
}
.toast-code {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--accent-lime);
  color: #111111;
  font-weight: 900;
  font-size: 12px;
}
.toast-name {
  font-size: 14px;
  font-weight: 900;
  color: #ffffff;
}
.toast-en {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 1px;
  color: var(--text-muted);
}

/* === TOP BAR === */
.zzz-topbar {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: none;
  z-index: 15;
}
.zzz-topbar > * {
  pointer-events: auto;
}

.zzz-brand-group {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: 2px;
}
.brand-logo {
  width: 28px;
  height: 28px;
  flex: none;
  display: block;
  object-fit: contain;
  transform: translateY(-1px);
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.16));
}
.brand-titles {
  display: flex;
  flex-direction: column;
}
.map-title {
  margin: 0;
  font-size: 17px;
  font-weight: 900;
  line-height: 1.08;
  color: #ffffff;
  letter-spacing: 0.6px;
  white-space: nowrap;
  -webkit-text-stroke: 3.4px #121214;
  paint-order: stroke fill;
  text-shadow: 0 2px 5px rgba(0, 0, 0, 0.25);
}

/* Authentic ZZZ Action Capsule Buttons (thick gray outer rim #4A4C52 + recessed black seam + pitch-black #0F1012 core) */
.zzz-top-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.zzz-pill,
.zzz-icon-pill {
  height: 34px;
  border-radius: 999px;
  border: 2.6px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.028) 0 2px, transparent 2px 5px),
    #0e0f11;
  color: #ffffff;
  font-weight: 900;
  font-size: 12.5px;
  letter-spacing: 0.6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  box-shadow:
    0 0 0 1.2px #09090b,
    0 4px 10px rgba(0, 0, 0, 0.32),
    inset 0 0 0 1.8px #070709;
  transition: transform 0.14s ease, border-color 0.14s ease, filter 0.14s ease;
  white-space: nowrap;
}
.zzz-pill {
  min-width: 86px;
  padding: 0 13px 0 4px;
}
.pill-badge {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1.8px solid #08080a;
  display: grid;
  place-items: center;
  flex: none;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
.pill-badge svg {
  width: 12px;
  height: 12px;
  color: #0b0c0e;
}
.pill-badge.badge-cyan {
  background: #00beff;
}
.pill-badge.badge-gold {
  background: #f6c026;
}
.pill-badge.badge-orange {
  background: #f06a14;
}
.pill-badge.badge-emerald {
  background: #22e58b;
  box-shadow: 0 0 8px rgba(34, 229, 139, 0.7);
}
.pill-badge.badge-gray {
  background: #6c7078;
}
.live-dot-core {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #0b0c0e;
}
.live-pill.is-tracking {
  border-color: #22e58b;
}
.live-popover {
  top: 54px;
  right: 12px;
  width: 286px;
  max-height: calc(100vh - 116px);
}
.live-tray {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.disclaimer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background:
    repeating-linear-gradient(-45deg, rgba(0, 0, 0, 0.24) 0 4px, transparent 4px 10px),
    rgba(8, 9, 12, 0.72);
  backdrop-filter: blur(8px);
  display: grid;
  place-items: center;
  padding: 18px;
}
.zzz-guide-modal {
  width: min(620px, 100%);
  border-radius: 18px;
  border: 2.5px solid #2d2f36;
  background: #141518;
  box-shadow:
    0 0 0 2px #070709,
    0 24px 60px rgba(0, 0, 0, 0.76);
  overflow: hidden;
}
.guide-header {
  height: 54px;
  padding: 0 18px 0 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background:
    radial-gradient(rgba(255, 255, 255, 0.055) 1px, transparent 1px) 0 0 / 5px 5px,
    linear-gradient(180deg, #1b1c20 0%, #101114 100%);
  border-bottom: 1.5px solid #09090b;
}
.guide-title {
  font-size: 16.5px;
  font-weight: 900;
  color: #f4f5f7;
  letter-spacing: 0.8px;
}
.guide-close-pill {
  width: 44px;
  height: 28px;
  border-radius: 10px 14px 10px 14px;
  border: 2.5px solid #09090b;
  background: linear-gradient(180deg, #f24a24 0%, #d42b12 100%);
  color: #0b0c0e;
  display: grid;
  place-items: center;
  cursor: pointer;
  transform: skewX(-10deg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
  transition: filter 0.14s ease, transform 0.14s ease;
}
.guide-close-pill svg {
  width: 15px;
  height: 15px;
  transform: skewX(10deg);
}
.guide-close-pill:hover {
  filter: brightness(1.12);
}
.guide-close-pill:active {
  transform: skewX(-10deg) scale(0.94);
}
.guide-shell {
  padding: 16px 20px 18px;
  background:
    repeating-linear-gradient(-45deg, rgba(0, 0, 0, 0.14) 0 18px, transparent 18px 36px),
    #1c1d21;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.guide-screen {
  border-radius: 14px;
  background: #060709;
  border: 1.5px solid #26282e;
  padding: 16px;
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 16px;
  align-items: stretch;
}
.guide-left {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.guide-sub-pill {
  display: inline-flex;
  align-items: center;
  padding: 6px 14px;
  border-radius: 999px;
  background: linear-gradient(180deg, #32343b 0%, #26282e 100%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #ffffff;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.4px;
}
.guide-copy {
  margin: 0;
  padding: 0 4px;
  font-size: 12.5px;
  line-height: 1.68;
  color: #e4e6ec;
  font-weight: 600;
}
.guide-hl {
  color: #ff9f1c;
  font-weight: 800;
}
.guide-right-card {
  border-radius: 12px;
  background:
    repeating-linear-gradient(-55deg, rgba(0, 0, 0, 0.18) 0 10px, transparent 10px 20px),
    #2f3138;
  border: 1.5px solid #444750;
  padding: 8px 8px 6px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
}
.guide-preview-frame {
  border-radius: 8px;
  overflow: hidden;
  border: 2px solid #09090b;
  background: #14161a;
}
.guide-roi-svg {
  display: block;
  width: 100%;
  height: auto;
}
.guide-card-foot {
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 1px;
  color: rgba(10, 11, 14, 0.55);
  text-align: right;
  padding-right: 4px;
}
.guide-footer {
  display: flex;
  justify-content: center;
}
.guide-btn-dock {
  padding: 4px;
  border-radius: 999px;
  background: #2b2d34;
  border: 1.5px solid #0c0d10;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.guide-ok-btn {
  min-width: 148px;
  height: 32px;
  padding: 0 24px;
  border-radius: 999px;
  border: 1.5px solid #4c4f58;
  background: linear-gradient(180deg, #1b1d22 0%, #0d0e11 100%);
  color: #f3f5f8;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.8px;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease, transform 0.12s ease;
}
.guide-ok-btn:hover {
  border-color: #d8df00;
  background: #e4ec00;
  color: #0b0c0e;
}
.guide-ok-btn:active {
  transform: scale(0.96);
}
@media (max-width: 580px) {
  .guide-screen {
    grid-template-columns: 1fr;
  }
  .guide-right-card {
    display: none;
  }
}
.live-action-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.live-status-card {
  padding: 9px 11px;
  border-radius: 10px;
  background: #1e1f22;
  border: 1.5px solid #35373d;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.live-status-card.tone-ok {
  border-color: rgba(34, 229, 139, 0.55);
  background: rgba(34, 229, 139, 0.08);
}
.live-status-card.tone-warn {
  border-color: rgba(255, 211, 38, 0.55);
  background: rgba(255, 211, 38, 0.08);
}
.live-status-card.tone-wait {
  border-color: rgba(240, 106, 20, 0.55);
  background: rgba(240, 106, 20, 0.08);
}
.live-status-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: #ffffff;
}
.live-status-head code {
  font-size: 11px;
  color: #a8b2c1;
}
.live-status-sub {
  font-size: 11.5px;
  color: #c2c6ce;
  line-height: 1.4;
}
.live-win-meta {
  font-size: 10.5px;
  color: #8b95a5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cal-ok {
  color: #22e58b;
  font-weight: 700;
}
.live-select {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1.5px solid #44464e;
  background: #141518;
  color: #eef1f5;
  font-size: 12px;
  outline: none;
}
.live-select:focus {
  border-color: #d8df00;
}
.live-toggle-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.live-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 10px;
  border-radius: 8px;
  background: #202125;
  font-size: 12px;
  color: #e4e7ec;
  cursor: pointer;
}
.live-toggle-row input {
  accent-color: #d8df00;
  width: 15px;
  height: 15px;
  cursor: pointer;
}
.live-preview-box {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 8px;
  border-radius: 10px;
  background: #111214;
  border: 1.5px solid #35373d;
  min-height: 180px;
}
.live-preview-img {
  width: 196px;
  height: 196px;
  object-fit: contain;
  border-radius: 8px;
}
.live-preview-empty {
  font-size: 11.5px;
  color: #8b95a5;
}

/* === PURE MINI RADAR MODE (Ultra-minimal 2-element overlay) === */
.mini-hud-layer {
  position: absolute;
  top: 10px;
  left: 10px;
  right: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
  z-index: 25;
}
.mini-hud-layer > * {
  pointer-events: auto;
}
.mini-status-chip {
  height: 26px;
  padding: 0 10px 0 8px;
  border-radius: 999px;
  border: 1.5px solid rgba(255, 255, 255, 0.14);
  background: rgba(14, 15, 18, 0.68);
  backdrop-filter: blur(8px);
  color: #f3f5f8;
  font-size: 11px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
  transition: background 0.15s ease, border-color 0.15s ease;
}
.mini-status-chip.needs-recenter {
  border-color: #d8df00;
  background: rgba(14, 15, 18, 0.88);
  color: #eef56b;
}
.mini-status-chip:hover {
  background: rgba(14, 15, 18, 0.92);
  border-color: #d8df00;
}
.mini-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.mini-status-dot.badge-emerald {
  background: #22e58b;
  box-shadow: 0 0 8px rgba(34, 229, 139, 0.85);
}
.mini-status-dot.badge-gold {
  background: #ffd326;
}
.mini-status-dot.badge-orange {
  background: #f06a14;
}
.mini-status-dot.badge-gray {
  background: #777b84;
}
.mini-status-text {
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mini-expand-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.14);
  background: rgba(14, 15, 18, 0.56);
  backdrop-filter: blur(8px);
  color: #e4e7ee;
  display: grid;
  place-items: center;
  cursor: pointer;
  padding: 0;
  opacity: 0.55;
  transition: opacity 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.mini-expand-btn svg {
  width: 13px;
  height: 13px;
}
.mini-hud-layer:hover .mini-expand-btn,
.mini-expand-btn:hover {
  opacity: 1;
  background: rgba(14, 15, 18, 0.92);
  border-color: #d8df00;
}
.settings-github-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: #aeb5c2;
  font-size: 13px;
  font-weight: 700;
  text-decoration: none;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.settings-github-link svg {
  width: 15px;
  height: 15px;
  flex: none;
}
.settings-github-link .gh-ext {
  margin-left: auto;
  color: #7d8594;
  font-size: 12px;
}
.settings-github-link:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.05);
}
.pill-text {
  flex: 1;
  text-align: center;
}
.pill-text.is-italic {
  font-style: italic;
}
.zzz-icon-pill {
  width: 34px;
  padding: 0;
  text-decoration: none;
  box-sizing: border-box;
}
.zzz-icon-pill svg {
  width: 16px;
  height: 16px;
}
.zzz-pill:hover,
.zzz-icon-pill:hover {
  border-color: #d8df00;
  filter: brightness(1.06);
}
.zzz-pill:active,
.zzz-icon-pill:active {
  transform: scale(0.95);
}
.zzz-pill.active,
.zzz-icon-pill.active {
  position: relative;
  isolation: isolate;
  background: transparent;
  border-color: transparent;
  color: #0b0c0e;
  box-shadow: none;
}
.zzz-pill.active::before,
.zzz-icon-pill.active::before {
  content: "";
  position: absolute;
  inset: -5.5px;
  z-index: -1;
  border-radius: 999px;
  border: none;
  animation: zzz-accent-breathe 1.52s ease-in-out infinite;
  will-change: transform, background-color;
}
.zzz-pill.active:hover::before,
.zzz-pill.active:focus-visible::before,
.zzz-icon-pill.active:hover::before,
.zzz-icon-pill.active:focus-visible::before {
  animation:
    zzz-accent-breathe 1.52s ease-in-out infinite,
    zzz-key-swell 0.76s linear infinite;
}
.zzz-pill.active .pill-badge {
  background: #101113;
}
.zzz-pill.active .pill-badge svg {
  animation: zzz-icon-breathe 1.52s ease-in-out infinite;
}
.zzz-pill.active .pill-badge.badge-emerald .live-dot-core {
  background: #22e58b;
  box-shadow: 0 0 6px rgba(34, 229, 139, 0.85);
}
.zzz-pill.active .pill-badge.badge-gold .live-dot-core {
  background: #f6c026;
}
.zzz-pill.active .pill-badge.badge-orange .live-dot-core {
  background: #f06a14;
}
.zzz-pill.active .pill-badge.badge-gray .live-dot-core {
  animation: zzz-accent-breathe 1.52s ease-in-out infinite;
}

/* === RIGHT COLLAPSIBLE DETAIL CARD (Rigid fixed-width slide via GPU transform — zero text reflow) === */
.zzz-detail-drawer {
  position: absolute;
  top: 54px;
  right: 12px;
  width: 296px;
  max-height: calc(100vh - 118px);
  z-index: 14;
  transform: translateX(0);
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.zzz-detail-drawer.collapsed {
  transform: translateX(calc(100% + 18px));
}
.zzz-detail-drawer.collapsed .zzz-card-shell {
  pointer-events: none;
}
.drawer-collapse-tab {
  position: absolute;
  left: -24px;
  top: 18px;
  width: 24px;
  height: 46px;
  padding: 0;
  border-radius: 11px 0 0 11px;
  border: 2.5px solid #0b0b0d;
  border-right: none;
  background: #2b2d31;
  color: var(--accent-lime);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: -4px 4px 12px rgba(0, 0, 0, 0.28);
  pointer-events: auto;
  transition: background 0.14s ease, color 0.14s ease;
}
.drawer-collapse-tab:hover {
  background: #36383e;
}
.drawer-collapse-tab svg {
  width: 14px;
  height: 14px;
  display: block;
  transition: transform 0.2s ease;
}
.drawer-collapse-tab svg.flipped {
  transform: rotate(180deg);
}

.zzz-card-shell {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 166px);
  border-radius: 18px;
  background: linear-gradient(180deg, #37393e 0%, #2a2c30 14%, #24262a 100%);
  border: 2.8px solid #0a0a0c;
  box-shadow:
    0 14px 32px rgba(18, 17, 15, 0.42),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.24),
    inset 0 -2px 0 rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.card-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px 10px;
}
.card-title-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.card-type-img {
  width: 28px;
  height: 28px;
  object-fit: contain;
  flex: none;
}
.card-head-title {
  margin: 0;
  font-size: 16.5px;
  font-weight: 900;
  color: #ffffff;
  letter-spacing: 0.4px;
  line-height: 1.25;
  text-shadow: 0 1.5px 0 #0b0b0d;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Recessed Inner Black Screen Chassis */
.card-screen {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0 10px;
  border-radius: 13px;
  background: #1b1c1f;
  border: 2.2px solid #0c0d0f;
  box-shadow:
    inset 0 2px 6px rgba(0, 0, 0, 0.55),
    0 1px 0 rgba(255, 255, 255, 0.08);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.card-preview-box {
  flex: 0 0 auto;
  position: relative;
  margin: 10px 10px 0;
  height: 126px;
  border-radius: 10px;
  overflow: hidden;
  border: 2px solid #0c0d0f;
  background: #14171f;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 2px 8px rgba(0, 0, 0, 0.35);
}
.card-preview-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 54%;
  display: block;
}
.card-preview-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse at center, transparent 58%, rgba(10, 12, 16, 0.45) 100%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.05) 0%, transparent 24%, transparent 72%, rgba(12, 14, 18, 0.42) 100%);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.card-banner {
  flex: 0 0 auto;
  position: relative;
  padding: 12px 13px;
  background: linear-gradient(135deg, #212a36 0%, #171d26 55%, #13161b 100%);
  border-bottom: 2px solid #0c0d0f;
  overflow: hidden;
}
.banner-grid-bg {
  position: absolute;
  inset: 0;
  background:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.04) 0 1px, transparent 1px 18px),
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.04) 0 1px, transparent 1px 18px);
  pointer-events: none;
}
.banner-top-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.banner-badge {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1.8px solid #0b0b0d;
  font-size: 11px;
  font-weight: 900;
}
.banner-verify {
  font-size: 11px;
  font-weight: 700;
  color: #b4b8c2;
}
.banner-verify.ok {
  color: #5be6b8;
}
.banner-verify.warn {
  color: #f5b638;
}
.banner-loc {
  position: relative;
  font-size: 13px;
  font-weight: 800;
  color: #eef0f5;
  letter-spacing: 0.3px;
}

.card-status-strip {
  flex: 0 0 auto;
  margin: 10px 10px 0;
  padding: 7px 13px;
  border-radius: 999px;
  background: linear-gradient(180deg, #27292d 0%, #1f2024 100%);
  border: 2px solid #0c0d0f;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.strip-label {
  font-size: 12.5px;
  font-weight: 800;
  color: #f4f3ef;
}
.strip-count {
  font-size: 12.5px;
  font-weight: 900;
  color: #d6d8df;
  letter-spacing: 0.5px;
}
.strip-count.done {
  color: var(--accent-lime);
}

.card-body {
  flex: 0 0 auto;
  position: relative;
  padding: 13px 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
  overflow: hidden;
}
.card-watermark {
  position: absolute;
  right: -6px;
  bottom: 4px;
  font-size: 32px;
  font-weight: 900;
  letter-spacing: 2px;
  color: rgba(255, 255, 255, 0.032);
  pointer-events: none;
}
.card-desc {
  position: relative;
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: #efeee9;
  line-height: 1.6;
}
.card-desc-hint {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: #d6d9e0;
}
.hint-warn-icon {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  color: #f5b638;
}
.hl-amber {
  color: #f5a623;
  font-weight: 800;
}

.card-action-stack {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.card-mini-grid {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.card-mini-btn {
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  border: 2px solid #44474e;
  background: #121316;
  color: #e6e5e0;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 0 0 1.2px #09090b;
  transition: border-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
}
.card-mini-btn:hover {
  border-color: var(--accent-lime);
  color: var(--accent-lime);
}
.card-mini-btn:active {
  transform: scale(0.96);
}

.card-footer {
  flex: 0 0 auto;
  padding: 12px 24px 8px;
  display: flex;
  justify-content: center;
}
.card-primary-pill {
  max-width: 240px;
}

.card-screw-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px 8px;
}
.screw-rivet {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #555860, #1a1b1e);
  border: 1px solid #0b0b0d;
  position: relative;
}
.screw-rivet::after {
  content: "";
  position: absolute;
  left: 1px;
  right: 1px;
  top: 3px;
  height: 1px;
  background: #0a0a0c;
  transform: rotate(-35deg);
}
.mapsystem-plaque {
  padding: 1px 12px;
  border-radius: 999px;
  background: #1b1c1f;
  border: 1px solid rgba(0, 0, 0, 0.55);
  font-size: 8.5px;
  font-weight: 800;
  letter-spacing: 1.6px;
  color: #54575e;
}

/* Industrial ZZZ Gray-Rim / Pitch-Black Core Buttons (matches 脱离卡死 / 暂离 / 退出) */
.zzz-btn {
  width: 100%;
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  border: 3px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.028) 0 2px, transparent 2px 5px),
    #0e0f11;
  color: #ffffff;
  font-size: 14px;
  font-weight: 900;
  line-height: 1;
  letter-spacing: 0.6px;
  cursor: pointer;
  box-shadow:
    0 0 0 1.5px #09090b,
    inset 0 0 0 2px #070709;
  transition: transform 0.12s ease, border-color 0.14s ease, filter 0.14s ease;
}
.zzz-btn:hover {
  border-color: #70737c;
  filter: brightness(1.08);
}
.zzz-btn:active {
  transform: scale(0.96);
}
.zzz-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.zzz-btn.primary {
  position: relative;
  isolation: isolate;
  background: transparent;
  border-color: transparent;
  color: #0b0c0e;
  box-shadow: none;
}
.zzz-btn.primary::before {
  content: "";
  position: absolute;
  inset: -4px;
  z-index: -1;
  border-radius: 13px;
  border: none;
  animation:
    zzz-accent-breathe 1.52s ease-in-out infinite,
    zzz-key-swell 0.76s linear infinite;
  will-change: transform, background-color;
}
.card-primary-pill {
  position: relative;
  isolation: isolate;
}
.card-primary-pill:hover,
.card-primary-pill:focus-visible {
  background: transparent;
  border-color: transparent;
  color: #0b0c0e;
  box-shadow: none;
  filter: none;
}
.card-primary-pill:hover::before,
.card-primary-pill:focus-visible::before {
  content: "";
  position: absolute;
  inset: -4.5px;
  z-index: -1;
  border-radius: 999px;
  border: none;
  animation:
    zzz-accent-breathe 1.52s ease-in-out infinite,
    zzz-key-swell 0.76s linear infinite;
  will-change: transform, background-color;
}
.zzz-btn.accent {
  background: #142214;
  color: #a9ff88;
  border-color: #5b8c57;
}
.zzz-btn.subtle {
  height: 36px;
  font-size: 12.5px;
}
.zzz-btn.mini {
  height: 32px;
  font-size: 12px;
  padding: 0 8px;
}
.zzz-btn.danger {
  background: #2b1113;
  border-color: #8f3a3f;
  color: #ffc2c4;
}
/* === POPOVERS (Clean Single-Surface Minimal Panels for Live / Route / Legend / Settings) === */
.zzz-popover {
  position: absolute;
  top: 54px;
  right: 12px;
  width: 286px;
  max-height: calc(100vh - 116px);
  z-index: 24;
  display: flex;
  flex-direction: column;
}
.pop-sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sec-divider {
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  padding-top: 10px;
}
.pop-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 700;
  color: #a9afb9;
}
.text-action {
  border: none;
  background: transparent;
  padding: 0;
  color: #dce230;
  font-weight: 700;
  font-size: 12px;
  cursor: pointer;
}
.text-action:hover {
  color: #eef55c;
}

/* Clean Unified Panel Shell (Matches bottom-left #2f3033 matte charcoal tone) */
.zzz-legend-shell {
  padding: 0;
  width: 286px;
  border-radius: 14px;
  background: #2f3033;
  border: 1.8px solid #141517;
  box-shadow:
    0 14px 32px rgba(14, 13, 11, 0.42),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
  overflow: hidden;
  gap: 0;
}
.legend-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: transparent;
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
  font-size: 13px;
  font-weight: 800;
  color: #f6f7f9;
  letter-spacing: 0.3px;
}
.panel-close-btn {
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #aeb4be;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.panel-close-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}
.panel-close-btn:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
}
.zzz-red-x {
  width: 36px;
  height: 28px;
  padding: 0;
  border-radius: 999px;
  border: 2.2px solid #09090b;
  background: linear-gradient(180deg, #e73b27 0%, #bf2015 100%);
  color: #0b0b0d;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  box-shadow:
    0 0 0 1.4px #d4311c,
    inset 0 1px 0 rgba(255, 200, 190, 0.34);
  transition: transform 0.12s ease, background 0.14s ease;
}
.zzz-red-x svg {
  width: 14px;
  height: 14px;
  display: block;
}
.zzz-red-x:hover {
  background: linear-gradient(180deg, #f34d39 0%, #cf291c 100%);
}
.zzz-red-x:active {
  transform: scale(0.92);
}
.legend-tray {
  margin: 0;
  padding: 12px 14px 14px;
  border-radius: 0;
  background: transparent;
  border: none;
  display: flex;
  flex-direction: column;
  gap: 11px;
  overflow-y: auto;
  max-height: calc(100vh - 196px);
}

/* Segmented Control (ZZZ Filter Pill Tabs) */
.seg-track {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 0;
  background: transparent;
}
.seg-track.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}
.seg-track.four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}
.seg-track.four .seg-item {
  padding: 0 5px;
  font-size: 11.5px;
}
.seg-item {
  height: 30px;
  min-width: 0;
  border: 1.5px solid #3f434b;
  border-radius: 999px;
  padding: 0 10px;
  font-size: 12.5px;
  font-weight: 800;
  white-space: nowrap;
  color: #e4e7ee;
  background: #1d1f23;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.seg-track.three .seg-item {
  padding: 0 7px;
  font-size: 12px;
  gap: 4px;
}
.seg-track.three .tab-count {
  font-size: 10.5px;
  padding: 0 4px;
  line-height: 15px;
}
.seg-item:hover {
  background: #272a30;
  border-color: #5c616d;
  color: #ffffff;
}
.seg-item.active {
  background: #008cff;
  border-color: #008cff;
  color: #ffffff;
}

/* Flat Popover Buttons */
.ui-btn-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.ui-btn-row.single-btn {
  grid-template-columns: 1fr;
}
.ui-btn-row.planner-btns {
  grid-template-columns: 1.6fr 1fr;
}
.ui-btn {
  height: 32px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1.5px solid #3f434c;
  background:
    radial-gradient(rgba(255, 255, 255, 0.035) 0.8px, transparent 0.8px) 0 0 / 4px 4px,
    #16181c;
  color: #f0f2f6;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.2px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
}
.ui-btn .btn-ico {
  width: 13px;
  height: 13px;
  flex: none;
}
.ui-btn:hover {
  background-color: #1f2228;
  border-color: #676c78;
  color: #ffffff;
}
.ui-btn:active {
  transform: scale(0.98);
}
.ui-btn.mini {
  height: 28px;
  font-size: 11.5px;
  padding: 0 9px;
}
.ui-btn-accent {
  border-color: rgba(126, 208, 32, 0.45);
  color: #f4f6f9;
}
.ui-btn-accent .btn-ico {
  color: #7ad620;
}
.ui-btn-accent:hover {
  border-color: rgba(138, 224, 38, 0.78);
  color: #ffffff;
}
.ui-btn-danger {
  border-color: rgba(232, 72, 92, 0.45);
  color: #f6d5d9;
}
.ui-btn-danger .btn-ico {
  color: #f05466;
}
.ui-btn-danger:hover {
  border-color: rgba(240, 84, 102, 0.78);
  color: #ffffff;
}

/* Flat Toggle Switch Rows */
.flat-switch-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.flat-switch-row {
  width: 100%;
  border: none;
  border-radius: 8px;
  background: transparent;
  padding: 7px 6px;
  color: #e4e7ee;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.flat-switch-row:hover {
  background: rgba(255, 255, 255, 0.05);
}
.flat-switch-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.flat-switch-copy strong {
  font-size: 13px;
  font-weight: 700;
  color: #edf0f5;
  line-height: 1.25;
}
.flat-switch-copy strong.dev-label {
  color: #c9cf24;
}
.flat-switch-copy small {
  font-size: 11px;
  font-weight: 500;
  color: #a1a7b2;
  line-height: 1.25;
}
.ui-switch {
  position: relative;
  width: 36px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #1b1d22;
  flex: none;
  box-sizing: border-box;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}
.ui-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #d8dce4;
  transition: transform 0.16s ease, background-color 0.16s ease;
}
.ui-switch.on {
  background: #52bd00;
  border-color: #52bd00;
}
.ui-switch.on::after {
  transform: translateX(18px);
  background: #ffffff;
}

/* Flat Select Trigger */
.ui-select-trigger {
  width: 100%;
  height: 36px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(0, 0, 0, 0.22);
  color: #f2f4f7;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}
.ui-select-trigger:hover,
.ui-select-trigger.open {
  border-color: rgba(201, 207, 36, 0.7);
  background: rgba(0, 0, 0, 0.3);
}
.ui-select-val {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ui-floor-pill {
  font-size: 11px;
  font-weight: 800;
  color: #c9cf24;
  flex: none;
}
.ui-select-caret {
  width: 11px;
  height: 11px;
  color: #8f96a3;
  flex: none;
  transition: transform 0.15s ease;
}
.ui-select-caret.open {
  transform: rotate(180deg);
}

/* Unified Legend 2-Column Pill Grid */
.legend-popover {
  width: min(312px, calc(100vw - 24px));
}
.legend-flat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.legend-flat-item {
  height: 30px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1.4px solid rgba(255, 255, 255, 0.22);
  background: #22252b;
  color: #f4f6fa;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: opacity 0.14s ease, background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.legend-flat-item:hover {
  background: #2b2f37;
  border-color: rgba(255, 255, 255, 0.36);
}
.legend-flat-item.off {
  opacity: 0.62;
  background: #17191d;
  border-color: #2d3038;
  color: #828894;
}
.legend-flat-item.off:hover {
  opacity: 0.88;
  background: #202329;
  border-color: #484d59;
  color: #d8dce4;
}
.leg-ico {
  width: 17px;
  height: 17px;
  object-fit: contain;
  flex: none;
}
.legend-flat-item.off .leg-ico {
  filter: grayscale(0.65);
  opacity: 0.55;
}
.leg-name {
  flex: 1;
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.leg-cnt {
  font: 700 11px Consolas, monospace;
  color: #bfc5d0;
  flex: none;
}
.legend-flat-item.off .leg-cnt {
  color: #6b707c;
}
.scene-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.scene-chip {
  height: 27px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1.4px solid #2e323a;
  background: #17191d;
  color: #848a96;
  font-size: 11.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}
.scene-chip:hover {
  color: #e4e8ef;
  background: #22252b;
  border-color: #4d525e;
}
.scene-chip.on {
  background: #23262c;
  border-color: rgba(255, 255, 255, 0.24);
  color: #f4f6fa;
}
.scene-chip.on:hover {
  background: #2c3038;
  border-color: rgba(255, 255, 255, 0.38);
}
.sw-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}

/* Clean Live Summary (No outer card frame) */
.live-summary {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.live-summary-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.live-summary-row strong {
  font-size: 14px;
  font-weight: 800;
  color: #ffffff;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-summary-row code {
  font-size: 11.5px;
  color: #8f96a3;
  flex: none;
}
.live-summary-sub {
  font-size: 12px;
  color: #9ba2af;
  padding-left: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.live-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #6c727f;
  flex: none;
}
.live-status-dot.tone-ok {
  background: #22e58b;
  box-shadow: 0 0 8px rgba(34, 229, 139, 0.65);
}
.live-status-dot.tone-warn {
  background: #ffd326;
}
.live-status-dot.tone-wait {
  background: #f59e0b;
}
.live-run-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #9ad7e6;
}

.setting-capsule-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.setting-row {
  position: relative;
  width: 100%;
  min-height: 44px;
  padding: 5px 5px 5px 14px;
  border-radius: 999px;
  border: 1.6px solid #34363d;
  background: linear-gradient(180deg, #25262a 0%, #1b1c20 100%);
  color: #f4f3ef;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  box-sizing: border-box;
}
.set-cap-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.set-cap-text strong {
  font-size: 13px;
  font-weight: 800;
  color: #f4f3ef;
  line-height: 1.25;
}
.set-cap-text strong.dev-label {
  color: var(--accent-lime);
}
.set-cap-text small {
  font-size: 10px;
  font-weight: 700;
  color: #8f929a;
  line-height: 1.25;
}
.zzz-dd-wrap {
  position: relative;
  flex: none;
}
.zzz-dd-wrap.full-width {
  width: 100%;
}
.zzz-dd-trigger {
  width: 112px;
  height: 34px;
  padding: 0 12px 0 15px;
  border-radius: 999px;
  border: 2.5px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.032) 0 2px, transparent 2px 5px),
    #0c0d0f;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  box-shadow:
    0 0 0 1.4px #08080a,
    inset 0 0 0 1.8px #070709;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.zzz-dd-trigger.full-width {
  width: 100%;
  height: 40px;
  padding: 0 14px 0 14px;
}
.zzz-dd-trigger.compact-dd {
  width: 74px;
  height: 28px;
  padding: 0 9px 0 11px;
}
.zzz-dd-trigger.compact-dd .dd-val {
  font-size: 12px;
}
.dd-val-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.dd-floor-tag {
  padding: 2px 7px;
  border-radius: 999px;
  background: #2b2d33;
  border: 1px solid #484b54;
  color: var(--accent-lime);
  font-size: 10.5px;
  font-weight: 900;
  line-height: 1.2;
  flex: none;
}
.dd-val.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.zzz-dd-trigger:hover {
  border-color: #70737c;
}
.zzz-dd-trigger.open {
  animation: zzz-rim-breathe 2.2s ease-in-out infinite;
}
.dd-val {
  font-size: 13.5px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.5px;
  color: #ffffff;
}
.dd-caret {
  width: 11px;
  height: 11px;
  color: #ffffff;
  flex: none;
  transition: transform 0.16s ease;
}
.dd-caret.open {
  transform: rotate(180deg);
}
.zzz-global-dd-menu {
  position: fixed;
  padding: 5px;
  border-radius: 16px;
  background: #2f3033;
  border: 2px solid #09090b;
  box-shadow:
    0 14px 32px rgba(0, 0, 0, 0.58),
    inset 0 1px 0 rgba(255, 255, 255, 0.09);
  display: flex;
  flex-direction: column;
  gap: 4px;
  z-index: 200;
  overflow-y: auto;
  box-sizing: border-box;
}
.zzz-global-dd-menu.variant-list {
  padding: 6px;
}
.zzz-dd-opt {
  width: 100%;
  height: 34px;
  border-radius: 999px;
  border: 1.8px solid transparent;
  background: transparent;
  color: #f4f3ef;
  font-size: 13.5px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.6px;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex: none;
  transition: background 0.12s ease, color 0.12s ease;
}
.zzz-dd-opt.opt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 13px;
  font-size: 13px;
  box-sizing: border-box;
}
.opt-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.opt-floor {
  font-size: 10.5px;
  font-weight: 900;
  font-style: normal;
  opacity: 0.68;
  flex: none;
}
.zzz-dd-opt.active .opt-floor {
  opacity: 0.9;
}
.zzz-dd-opt:hover {
  background: rgba(255, 255, 255, 0.08);
}
.zzz-dd-opt.active {
  position: relative;
  isolation: isolate;
  background: transparent;
  color: #0b0c0e;
  border-color: transparent;
}
.zzz-dd-opt.active::before {
  content: "";
  position: absolute;
  inset: -1px;
  z-index: -1;
  border-radius: inherit;
  border: 1.8px solid #09090b;
  animation: zzz-accent-breathe 1.52s ease-in-out infinite;
  will-change: background-color;
}
.legend-capsule-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.legend-capsule {
  width: 100%;
  height: 36px;
  padding: 0 14px 0 8px;
  border-radius: 999px;
  border: 1.6px solid #3c3e45;
  background: linear-gradient(180deg, #27282c 0%, #1d1e22 100%);
  color: #f4f3ef;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  transition: opacity 0.14s ease, border-color 0.14s ease, filter 0.14s ease;
}
.legend-capsule:hover {
  border-color: var(--accent-lime);
  filter: brightness(1.08);
}
.legend-capsule.off {
  opacity: 0.34;
}
.leg-cap-img {
  width: 24px;
  height: 24px;
  object-fit: contain;
  flex: none;
}
.leg-cap-name {
  flex: 1;
  text-align: center;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.4px;
}
.leg-cap-cnt {
  min-width: 22px;
  text-align: right;
  font: 900 12px Consolas, monospace;
  color: var(--accent-lime);
}
.mini-inline-ico {
  width: 16px;
  height: 16px;
  object-fit: contain;
  flex: none;
}

.toggle-chip-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.tgl-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border-radius: 10px;
  border: 2px solid #0c0c0e;
  background: #222225;
  color: #9e9d99;
  font-size: 11.5px;
  font-weight: 800;
  cursor: pointer;
}
.tgl-chip.on {
  background: #2e2f24;
  border-color: var(--accent-lime);
  color: #ffffff;
}
.sw-box {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  border: 1.5px solid #0b0b0b;
  flex: none;
}

/* Route Planner */
.field-group {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  z-index: 1;
}
.field-group.has-open {
  z-index: 35;
}
.field-group label {
  font-size: 11.5px;
  font-weight: 800;
  color: var(--text-muted);
  padding-left: 4px;
}
.btn-pair {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 8px;
}
.btn-pair.four {
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}
.route-box {
  padding: 10px;
  border-radius: 11px;
  background: #222225;
  border: 2px solid #0c0c0e;
  max-height: 210px;
  overflow-y: auto;
}
.route-ok {
  color: var(--accent-lime);
  font-size: 12.5px;
  margin-bottom: 6px;
}
.route-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11.5px;
  color: #e4e3de;
}
.step-tag {
  display: inline-block;
  padding: 1px 5px;
  margin-right: 5px;
  border-radius: 4px;
  background: #38383d;
  color: #ffffff;
  font-size: 10px;
  font-weight: 900;
}
.step-tag.cyan {
  background: var(--accent-cyan);
  color: #101417;
}
.step-tag.yellow {
  background: var(--accent-gold);
  color: #111111;
}
.route-err {
  color: #ff8c90;
  font-size: 12.5px;
}
.route-hint {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--accent-gold);
}

/* Settings & Developer Mode */
.dev-switch-sec {
  padding-top: 8px;
  border-top: 1.5px dashed rgba(255, 255, 255, 0.14);
}
.dev-console-body {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  border-radius: 11px;
  background: #121214;
  border: 2px solid #09090b;
}
.perf-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
}
.perf-strip > div {
  background: #1f1f22;
  border-radius: 7px;
  padding: 5px 4px;
  text-align: center;
}
.perf-strip span {
  display: block;
  font-size: 9.5px;
  color: var(--text-muted);
}
.perf-strip strong {
  font: 900 12px Consolas, monospace;
  color: var(--accent-cyan);
}
.dev-ver-line {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-muted);
}
.dev-ver-line code {
  color: var(--accent-lime);
  font-weight: 900;
}
.dev-status-text {
  margin: 4px 0 8px;
  font-size: 11px;
  color: #b7b6b2;
  font-weight: 800;
}
.dev-btn-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.dev-coord-card {
  padding: 9px 10px;
  border-radius: 10px;
  background: #121214;
  border: 1.5px dashed rgba(228, 236, 0, 0.38);
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dev-card-title {
  font-size: 10px;
  font-weight: 900;
  color: var(--accent-lime);
  letter-spacing: 0.6px;
  margin-bottom: 2px;
}
.dev-coord-card > div:not(.dev-card-title) {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-muted);
}
.dev-coord-card code {
  color: #e8e7e3;
  font-family: Consolas, monospace;
}

/* Developer Replay Debugger */
.zzz-replay-panel {
  position: absolute;
  left: 16px;
  bottom: 84px;
  width: 336px;
  z-index: 22;
  display: flex;
  flex-direction: column;
}
.replay-tag {
  padding: 4px 8px;
  border-radius: 7px;
  background: rgba(255, 211, 38, 0.14);
  border: 1px solid rgba(255, 211, 38, 0.4);
  color: var(--accent-gold);
  font-size: 11px;
  text-align: center;
}
.replay-scrub {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.scrub-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  color: var(--text-muted);
}
.live-analysis-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.live-analysis-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-muted);
}
.telemetry-mini {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
  font-size: 11px;
}
.telemetry-mini > div {
  background: #232326;
  padding: 5px 7px;
  border-radius: 7px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.telemetry-mini > div.span-2 {
  grid-column: span 2;
}
.telemetry-mini > div strong,
.telemetry-mini > div code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.telemetry-mini span {
  color: var(--text-muted);
  flex-shrink: 0;
}
.st-tracking {
  color: var(--accent-cyan);
}
.st-transition {
  color: var(--accent-gold);
}
.st-uncertain,
.st-lost {
  color: #ff8c90;
}
.minimap-box {
  display: flex;
  justify-content: center;
}
.minimap-canvas {
  border-radius: 50%;
  background: #141416;
}

/* === BOTTOM HUD BAR === */
.zzz-bottom-hud {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  pointer-events: none;
  z-index: 14;
}
.zzz-bottom-hud > * {
  pointer-events: auto;
}

.bottom-left-group {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
.gesture-hints {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 0 4px 2px;
  pointer-events: none;
}
.gesture-row {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.mouse-hint-ico {
  width: 22px;
  height: 22px;
  display: block;
  flex: none;
  filter: drop-shadow(0 1.5px 2px rgba(0, 0, 0, 0.2));
}
.gesture-label {
  font-size: 11.5px;
  font-weight: 900;
  line-height: 1.1;
  letter-spacing: 0.4px;
  color: #ffffff;
  -webkit-text-stroke: 3px #0b0b0d;
  paint-order: stroke fill;
  text-shadow: 0 1.5px 3px rgba(0, 0, 0, 0.28);
}

/* Official ZZZ Bottom-Left Compact Dual Drop-Up Pills (Floor + View Mode) */
.bottom-left-pills {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dropup-anchor {
  position: relative;
}
.zzz-floor-trigger {
  min-width: 122px;
  height: 34px;
  padding: 0 11px 0 13px;
  border-radius: 999px;
  border: 2.6px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.032) 0 2px, transparent 2px 5px),
    #0e0f11;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  box-shadow:
    0 0 0 1.2px #09090b,
    0 4px 10px rgba(0, 0, 0, 0.32),
    inset 0 0 0 1.8px #070709;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}
.zzz-floor-trigger.view-trigger {
  min-width: 96px;
}
.zzz-floor-trigger:hover {
  border-color: #70737c;
}
.zzz-floor-trigger:active {
  transform: scale(0.97);
}
.zzz-floor-trigger.open {
  animation: zzz-rim-breathe 2.2s ease-in-out infinite;
}
.trigger-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.trigger-name {
  font-size: 13.5px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.4px;
  color: #ffffff;
  white-space: nowrap;
}
.trigger-sub-badge {
  padding: 1.5px 6px;
  border-radius: 999px;
  background: #d8df00;
  animation: zzz-accent-breathe 1.52s ease-in-out infinite;
  color: #0e0f11;
  font-size: 10px;
  font-weight: 900;
  font-style: normal;
  line-height: 1.2;
  white-space: nowrap;
}
.trigger-caret {
  width: 11px;
  height: 11px;
  color: #ffffff;
  flex: none;
  transition: transform 0.18s ease;
}
.trigger-caret.open {
  transform: rotate(180deg);
}

/* Official ZZZ Dark Matte Drop-Up Floor & Sublayer Menu */
.zzz-floor-dropup {
  position: absolute;
  left: 0;
  bottom: 42px;
  width: 204px;
  padding: 6px;
  border-radius: 18px;
  background: #2f3033;
  border: 2px solid #0b0b0d;
  box-shadow:
    0 12px 26px rgba(14, 13, 11, 0.44),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  gap: 5px;
  z-index: 26;
}
.zzz-floor-dropup.view-dropup {
  width: 196px;
}
.floor-drop-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.floor-drop-item {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 2px solid transparent;
  background: transparent;
  color: #f4f3ef;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, transform 0.12s ease;
}
.floor-drop-item:hover {
  background: rgba(255, 255, 255, 0.08);
}
.floor-drop-item.active {
  position: relative;
  isolation: isolate;
  background: transparent;
  color: #0b0c0e;
  border-color: transparent;
}
.floor-drop-item.active::before {
  content: "";
  position: absolute;
  inset: -3px;
  z-index: -1;
  border-radius: 13px;
  border: none;
  animation:
    zzz-accent-breathe 1.52s ease-in-out infinite,
    zzz-key-swell 0.76s linear infinite;
  will-change: transform, background-color;
}
.floor-pin-diamond {
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  flex: none;
}
.floor-pin-diamond svg {
  width: 20px;
  height: 20px;
  display: block;
}
.floor-drop-name {
  flex: 1;
  text-align: left;
  font-size: 13.5px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.4px;
}
.floor-drop-code {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  opacity: 0.62;
}
.floor-drop-item.active .floor-drop-code {
  opacity: 0.85;
}

.floor-drop-subsec {
  margin-top: 2px;
  padding: 8px 6px 4px;
  border-top: 1.5px solid rgba(255, 255, 255, 0.09);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.floor-subsec-title {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.6px;
  color: #a4a6ad;
  padding-left: 4px;
}
.floor-subsec-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.floor-subsec-pills button {
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1.6px solid #44474e;
  background: #17181b;
  color: #dcdbd6;
  font-size: 12px;
  font-weight: 900;
  line-height: 1;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}
.floor-subsec-pills button:hover {
  border-color: #888b94;
}
.floor-subsec-pills button.active {
  position: relative;
  isolation: isolate;
  background: transparent;
  color: #0b0c0e;
  border-color: transparent;
}
.floor-subsec-pills button.active::before {
  content: "";
  position: absolute;
  inset: -1px;
  z-index: -1;
  border-radius: inherit;
  border: 1.8px solid #0b0b0d;
  animation: zzz-accent-breathe 1.52s ease-in-out infinite;
  will-change: background-color;
}

.zzz-dropup-enter-active,
.zzz-dropup-leave-active {
  transition: opacity 0.16s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
.zzz-dropup-enter-from,
.zzz-dropup-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

.bottom-center-group {
  position: absolute;
  left: 50%;
  bottom: 2px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.dev-pose-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.exp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 4px;
}
.exp-val {
  font-size: 12px;
  font-weight: 900;
  color: var(--accent-lime);
}
.zzz-inline-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 7px;
  border-radius: 999px;
  background: #17181b;
  border: 1.6px solid #09090b;
  outline: none;
  cursor: pointer;
}
.zzz-inline-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #e4e6ec 0%, #9b9fa8 48%, #575a62 100%);
  border: 2px solid #08080a;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.45), inset 0 1px 1px rgba(255, 255, 255, 0.55);
  cursor: pointer;
}

@media (prefers-reduced-motion: reduce) {
  .zzz-pill.active::before,
  .zzz-icon-pill.active::before,
  .zzz-btn.primary::before,
  .card-primary-pill:hover::before,
  .preset-btn.active::before,
  .floor-drop-item.active::before,
  .floor-subsec-pills button.active::before,
  .zzz-floor-trigger.open,
  .trigger-sub-badge {
    animation: none !important;
    background-color: #e4ec00;
  }
}

/* Official Floating ZZZ Zoom Bar (Direct on Canvas, No Outer Dock Container) */
.zzz-zoom-bar {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.zoom-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 50%;
  border: 2.4px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.032) 0 2px, transparent 2px 5px),
    #0d0e10;
  color: #f4f5f7;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    0 0 0 1.4px #08080a,
    0 3px 8px rgba(0, 0, 0, 0.28),
    inset 0 0 0 1.6px #070709;
  transition: transform 0.12s ease, border-color 0.14s ease, color 0.14s ease;
}
.zoom-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}
.zoom-btn.muted {
  color: #6b6e76;
}
.zoom-btn:hover {
  border-color: #d8df00;
  color: #ffffff;
}
.zoom-btn:active {
  transform: scale(0.92);
}
.zoom-range {
  -webkit-appearance: none;
  appearance: none;
  width: 156px;
  height: 7px;
  border-radius: 999px;
  background: linear-gradient(180deg, #3c3e44 0%, #2a2c31 100%);
  border: 1.8px solid #08080a;
  box-shadow:
    0 2px 5px rgba(0, 0, 0, 0.22),
    inset 0 1px 2px rgba(0, 0, 0, 0.65);
  outline: none;
  cursor: pointer;
}
.zoom-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 38% 32%, #f0f2f7 0%, #adb1ba 38%, #676b74 78%, #474a52 100%);
  border: 2px solid #08080a;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.45),
    inset 0 0 0 1.8px rgba(255, 255, 255, 0.28);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.14s ease;
}
.zoom-range::-webkit-slider-thumb:hover {
  transform: scale(1.08);
  box-shadow:
    0 0 0 2px #d8df00,
    0 2px 8px rgba(0, 0, 0, 0.5);
}
.zzz-route-play-bar {
  gap: 8px;
}
.route-play-btn.playing {
  border-color: #d8df00;
  color: #e8ee00;
}
.route-play-range {
  width: 210px;
  background: linear-gradient(
    90deg,
    #b6df10 0%,
    #f2e916 var(--pct, 0%),
    #2e3036 var(--pct, 0%),
    #2a2c31 100%
  );
}
.route-play-time-pill {
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 2.2px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.03) 0 2px, transparent 2px 5px),
    #0d0e10;
  color: #eef1f6;
  font-size: 11.5px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  box-shadow:
    0 0 0 1.4px #08080a,
    0 3px 8px rgba(0, 0, 0, 0.28),
    inset 0 0 0 1.4px #070709;
}
.route-speed-btn {
  width: auto;
  min-width: 34px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 800;
  color: #e8ee00;
}

.bottom-right-group {
  display: flex;
  align-items: center;
  gap: 10px;
}
.zzz-circle-btn,
.zzz-compass-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 2.6px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.028) 0 2px, transparent 2px 5px),
    #0e0f11;
  box-shadow:
    0 0 0 1.2px #09090b,
    0 4px 10px rgba(0, 0, 0, 0.32),
    inset 0 0 0 1.8px #070709;
  padding: 0;
  display: grid;
  place-items: center;
  color: #ffffff;
  cursor: pointer;
  transition: transform 0.14s ease, border-color 0.14s ease;
}
.zzz-circle-btn:hover,
.zzz-compass-btn:hover {
  transform: scale(1.06);
}
.zzz-circle-btn:active,
.zzz-compass-btn:active {
  transform: scale(0.94);
}
.zzz-circle-btn svg {
  width: 16px;
  height: 16px;
}
.zzz-compass-btn svg {
  width: 28px;
  height: 28px;
  transition: transform 0.15s ease;
}

.zzz-fallback-banner {
  position: absolute;
  top: 72px;
  left: 50%;
  transform: translateX(-50%);
  padding: 7px 14px;
  border-radius: 999px;
  background: #171719;
  border: 2px solid var(--accent-gold);
  color: var(--accent-gold);
  font-size: 12px;
  z-index: 30;
}

/* === TRANSITIONS === */
.zzz-pop-enter-active,
.zzz-pop-leave-active {
  transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}
.zzz-pop-enter-from,
.zzz-pop-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.97);
}
.zzz-modal-enter-active,
.zzz-modal-leave-active {
  transition: opacity 0.2s ease;
}
.zzz-modal-enter-active .disclaimer-modal,
.zzz-modal-leave-active .disclaimer-modal {
  transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.zzz-modal-enter-from,
.zzz-modal-leave-to {
  opacity: 0;
}
.zzz-modal-enter-from .disclaimer-modal,
.zzz-modal-leave-to .disclaimer-modal {
  opacity: 0;
  transform: translateY(-8px) scale(0.95);
}
.zzz-slide-right-enter-active,
.zzz-slide-right-leave-active {
  transition: opacity 0.22s ease, transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
.zzz-slide-right-enter-from,
.zzz-slide-right-leave-to {
  opacity: 0;
  transform: translateX(28px);
}
.zzz-toast-enter-active,
.zzz-toast-leave-active {
  transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}
.zzz-toast-enter-from,
.zzz-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, -12px);
}

/* === UNIFIED RESPONSIVE SAFEGUARDS (Keep identical compact UI sizes across all window sizes) === */
@media (max-width: 960px) {
  .bottom-center-group:not(.has-route-bar) {
    display: none;
  }
  .bottom-center-group.has-route-bar .route-play-range {
    width: 130px;
  }
}

@media (max-width: 820px) {
  .zzz-popover,
  .zzz-legend-shell {
    width: min(286px, calc(100vw - 24px));
  }
  .zzz-detail-drawer {
    width: min(296px, calc(100vw - 44px));
  }
}

@media (max-width: 520px) {
  .brand-titles {
    display: none;
  }
}

/* === TRUE MOBILE BOTTOM-SHEET MODE (<= 560px) === */
@media (max-width: 560px) {
  .zzz-popover.zzz-legend-shell {
    left: 10px;
    right: 10px;
    width: auto;
  }
  .zzz-detail-drawer {
    top: auto;
    left: 10px;
    right: 10px;
    bottom: 54px;
    width: auto;
    max-height: min(56vh, calc(100vh - 116px));
  }
  .zzz-detail-drawer.collapsed {
    transform: translateY(calc(100% + 70px));
  }
  .zzz-card-shell {
    max-height: min(56vh, calc(100vh - 116px));
  }
}

/* === RUN LIFECYCLE, SAVE MODAL & ROUTE ARCHIVE REVIEW === */
.route-play-banner {
  position: absolute;
  top: 76px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 22;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 11px;
  padding: 10px 16px;
  border-radius: 14px;
  background: rgba(15, 16, 20, 0.94);
  border: 2px solid #e4ec00;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
  max-width: min(460px, calc(100vw - 36px));
}
.route-play-banner.banner-loot {
  border-color: #22c55e;
}
.route-play-banner.banner-interact {
  border-color: #38bdf8;
}
.route-play-banner.banner-combat {
  border-color: #ff4d4f;
}
.route-play-banner.banner-stay {
  border-color: #f59e0b;
}
.route-play-banner.banner-transition {
  border-color: #38bdf8;
}
.route-play-banner.banner-end {
  border-color: #22c55e;
}
.rpb-tag {
  flex: none;
  padding: 4px 9px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 900;
  background: #e4ec00;
  color: #0e1013;
}
.banner-loot .rpb-tag { background: #22c55e; color: #071b0e; }
.banner-interact .rpb-tag { background: #38bdf8; color: #061826; }
.banner-combat .rpb-tag { background: #ff4d4f; color: #ffffff; }
.banner-stay .rpb-tag { background: #f59e0b; color: #1a1204; }
.banner-transition .rpb-tag { background: #38bdf8; color: #061826; }
.banner-end .rpb-tag { background: #22c55e; color: #071b0e; }
.rpb-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.rpb-copy strong {
  font-size: 14.5px;
  color: #ffffff;
  line-height: 1.3;
}
.rpb-copy small {
  font-size: 12.5px;
  color: #c2c8d2;
  line-height: 1.35;
}
.route-popover {
  width: min(336px, calc(100vw - 24px));
}
.route-result-flat {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow-y: auto;
}
.route-ok {
  font-size: 13px;
}
.route-list {
  font-size: 12.5px;
  gap: 5px;
}
.zzz-btn.danger {
  background: linear-gradient(180deg, #ff5b57, #d9363e);
  color: #ffffff;
  border-color: #ff7875;
}
.zzz-btn.danger:hover {
  filter: brightness(1.08);
}
.live-run-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 11px;
  border-radius: 8px;
  background: rgba(40, 199, 230, 0.08);
  border: 1px solid rgba(40, 199, 230, 0.28);
  font-size: 13px;
  color: #cfeff7;
}
.live-run-meta small {
  color: #9cb5bf;
  font-size: 11.5px;
}
.save-route-modal {
  max-width: 500px;
  width: calc(100vw - 32px);
}
.save-route-body {
  padding: 18px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 13px;
  color: #e6e8ec;
}
.save-route-lead {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: #d0d4dc;
}
.save-route-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.save-route-chips span,
.saved-active-chips span {
  font-size: 12.5px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: #23252a;
  border: 1px solid #3c4048;
  color: #e4ec00;
}
.save-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 700;
  color: #dce0e6;
}
.save-field input,
.save-field textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1.5px solid #3c4048;
  background: #141518;
  color: #ffffff;
  padding: 9px 11px;
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  outline: none;
}
.save-field input:focus,
.save-field textarea:focus {
  border-color: #e4ec00;
}
.save-route-actions {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
  margin-top: 4px;
}
.route-tab-bar {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  background: #141518;
  border: 1px solid #30333a;
}
.route-tab-btn {
  border: none;
  border-radius: 7px;
  padding: 8px 10px;
  font-size: 14px;
  font-weight: 800;
  color: #a6adb9;
  background: transparent;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.route-tab-btn.active {
  background: #e4ec00;
  color: #0e1013;
}
.tab-count {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  color: inherit;
}
.saved-detail-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.saved-back-btn {
  border: none;
  background: transparent;
  padding: 2px 0;
  color: #b4bac4;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
.saved-back-btn:hover {
  color: #ffffff;
}
.saved-floor-meta {
  font-size: 12px;
  font-weight: 700;
  color: #dce230;
  letter-spacing: 0.3px;
}
.saved-title-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.saved-title-block strong {
  font-size: 15.5px;
  line-height: 1.35;
  color: #ffffff;
}
.saved-title-block p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: #b0b6c0;
}
.route-mode-btns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.ui-btn-play {
  background: rgba(0, 0, 0, 0.24);
  border-color: rgba(255, 255, 255, 0.15);
  color: #f2f4f7;
}
.ui-btn-play:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.28);
  color: #ffffff;
}
.ui-btn-play.active {
  background: rgba(220, 226, 48, 0.12);
  border-color: rgba(220, 226, 48, 0.55);
  color: #eef28a;
}
.ui-btn-follow {
  background: rgba(0, 0, 0, 0.24);
  border-color: rgba(255, 255, 255, 0.15);
  color: #f2f4f7;
}
.ui-btn-follow:hover {
  background: rgba(34, 229, 139, 0.15);
  border-color: rgba(34, 229, 139, 0.5);
  color: #ffffff;
}
.ui-btn-follow.active {
  background: rgba(34, 229, 139, 0.2);
  border-color: #22e58b;
  color: #8af8c5;
}
.follow-status-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: #c9d1dd;
}
.follow-status-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.saved-scrubber-row {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px 11px;
  border-radius: 12px;
  background: rgba(10, 12, 16, 0.74);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}
.saved-scrubber-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.saved-floor-pill {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 800;
  color: #e4e8f0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.saved-time-code {
  flex: none;
  font-size: 11.5px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: #e4ec00;
}
.saved-time-sep {
  color: #6b7280;
  margin: 0 2px;
}
.saved-scrubber {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    #b6df10 0%,
    #f2e916 var(--pct, 0%),
    rgba(255, 255, 255, 0.14) var(--pct, 0%),
    rgba(255, 255, 255, 0.14) 100%
  );
  outline: none;
  cursor: pointer;
}
.saved-scrubber::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #f5ee26;
  border: 2.5px solid #121419;
  box-shadow: 0 0 0 1.5px rgba(245, 238, 38, 0.55), 0 2px 6px rgba(0, 0, 0, 0.55);
  cursor: pointer;
  transition: transform 0.12s ease;
}
.saved-scrubber::-webkit-slider-thumb:hover {
  transform: scale(1.16);
}
.saved-scrubber::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #f5ee26;
  border: 2.5px solid #121419;
  box-shadow: 0 0 0 1.5px rgba(245, 238, 38, 0.55);
  cursor: pointer;
}
.saved-scrubber-readonly {
  cursor: default;
  opacity: 0.92;
}
.saved-time-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: #b4bcc9;
}
.saved-play-tools {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.mini-text-btn {
  height: 26px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  color: #e2e6ee;
  font-size: 11.5px;
  font-weight: 800;
  padding: 0 10px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.mini-text-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  border-color: rgba(255, 255, 255, 0.28);
  color: #ffffff;
}
.mini-text-btn.accent {
  background: rgba(228, 236, 0, 0.1);
  border-color: rgba(228, 236, 0, 0.32);
  color: #eef452;
}
.mini-text-btn.accent:hover {
  background: rgba(228, 236, 0, 0.2);
  border-color: rgba(228, 236, 0, 0.6);
  color: #ffffff;
}
.saved-util-bar {
  display: flex;
  align-items: center;
}
.saved-overview-btn {
  width: 100%;
  height: 30px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: #cfd5e0;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.saved-overview-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(228, 236, 0, 0.4);
  color: #ffffff;
}
.saved-tl-section {
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.saved-tl-toggle {
  border: none;
  background: transparent;
  padding: 3px 0;
  color: #aeb5c2;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.saved-tl-toggle:hover {
  color: #ffffff;
}
.tl-arrow {
  display: inline-block;
  transition: transform 0.15s ease;
}
.tl-arrow.open {
  transform: rotate(180deg);
}
.saved-item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.saved-timeline {
  list-style: none;
  margin: 2px 0 0;
  padding: 0;
  max-height: 290px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.saved-timeline li {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 6px;
  border-radius: 7px;
  background: transparent;
  border: none;
  font-size: 13px;
  color: #dfe3eb;
  cursor: pointer;
}
.saved-timeline li:hover,
.saved-timeline li.active {
  background: rgba(201, 207, 36, 0.12);
  color: #ffffff;
}
.saved-timeline li.expanded {
  background: rgba(201, 207, 36, 0.14);
}
.tl-row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.tl-detail-caret {
  font-size: 10px;
  color: #7d8594;
  flex-shrink: 0;
  transition: transform 0.15s ease, color 0.15s ease;
}
.saved-timeline li:hover .tl-detail-caret,
.tl-detail-caret.open {
  color: #c9cf24;
}
.tl-detail-caret.open {
  transform: rotate(180deg);
}
.tl-detail {
  margin: 0 2px 2px 29px;
  padding: 6px 8px;
  border-left: 2px solid #c9cf24;
  border-radius: 0 6px 6px 0;
  background: rgba(14, 16, 20, 0.58);
  font-size: 12px;
  line-height: 1.55;
  color: #d4dbe8;
  white-space: normal;
  word-break: break-word;
  cursor: text;
  user-select: text;
}
.tl-badge {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 900;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.tl-start { background: #22c55e; color: #081a0e; }
.tl-end { background: #38bdf8; color: #071926; }
.tl-loot { background: #22c55e; color: #071b0e; }
.tl-interact { background: #38bdf8; color: #061826; }
.tl-combat { background: #ff4d4f; color: #ffffff; }
.tl-stay { background: #f59e0b; color: #1b1304; }
.tl-transition { background: #c9cf24; color: #111214; }
.tl-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.tl-time {
  font-size: 12px;
  color: #8b929f;
}
.saved-empty {
  padding: 18px 8px;
  font-size: 13px;
  line-height: 1.5;
  color: #8b929f;
  text-align: center;
}
.saved-route-list {
  display: flex;
  flex-direction: column;
}
.saved-route-item {
  padding: 10px 6px;
  border-radius: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: transparent;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background-color 0.12s ease;
}
.saved-route-item:last-child {
  border-bottom: none;
}
.saved-route-item:hover {
  background: rgba(255, 255, 255, 0.05);
}
.saved-item-top strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  color: #f4f5f8;
}
.saved-del-btn {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: #7c8390;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 0.14s ease, background-color 0.14s ease;
}
.saved-del-btn svg {
  width: 13px;
  height: 13px;
  display: block;
}
.saved-del-btn:hover {
  color: #ff4d4f;
  background: rgba(255, 77, 79, 0.14);
}
.saved-item-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: #b4bac4;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.saved-item-meta {
  display: flex;
  gap: 6px;
  font-size: 12px;
  color: #9ba1ac;
}

/* === TUTORIAL VIDEO WHITELIST & DUAL-TRACK SYNC === */
.video-whitelist-hint {
  font-size: 12px;
  line-height: 1.45;
  color: #9ba1ac;
  background: rgba(0, 140, 255, 0.08);
  border: 1px solid rgba(0, 140, 255, 0.22);
  border-radius: 10px;
  padding: 8px 10px;
}
.video-whitelist-hint code {
  color: #e4ec00;
  font-size: 11px;
}
.video-badge {
  flex: none;
  font-size: 10.5px;
  font-weight: 800;
  color: #0b0b0b;
  background: #e4ec00;
  border-radius: 999px;
  padding: 2px 7px;
  letter-spacing: 0.02em;
}
.video-title-ellipsis {
  display: block;
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.video-author-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
  font-size: 12px;
  color: #b4bac4;
}
.video-bvid-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: #8b929f;
  background: rgba(255, 255, 255, 0.06);
  padding: 1px 6px;
  border-radius: 5px;
}
.video-sub-desc {
  margin: 4px 0 0;
  font-size: 12px;
  color: #9ba1ac;
}
.video-sync-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 10px;
  background: #1b1d22;
  border: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 12px;
}
.video-sync-bar-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #e4e7ee;
  font-weight: 700;
}
.video-source-pill {
  flex: none;
  font-size: 10.5px;
  font-weight: 800;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #9ba1ac;
}
.video-source-pill.src-embedded {
  background: rgba(0, 140, 255, 0.2);
  color: #7cc4ff;
}
.video-source-pill.src-extension {
  background: rgba(34, 197, 94, 0.2);
  color: #86efac;
}
.video-sync-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #6c7380;
  flex: none;
  transition: background-color 0.16s ease, box-shadow 0.16s ease;
}
.video-sync-dot.ready {
  background: #f59e0b;
}
.video-sync-dot.live {
  background: #22c55e;
  box-shadow: 0 0 8px rgba(34, 197, 94, 0.75);
}
.video-dock-error {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11.5px;
  color: #ffb84d;
  background: rgba(255, 184, 77, 0.1);
}
.video-legal-note {
  margin: 2px 0 0;
  font-size: 11px;
  line-height: 1.45;
  color: #7c8390;
}

/* === DOWNLOADS & UPDATE POPOVER === */
.dl-icon-btn {
  position: relative;
}
.dl-update-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #e4ec00;
  box-shadow: 0 0 8px rgba(228, 236, 0, 0.9);
  pointer-events: none;
}
.downloads-popover {
  width: min(326px, calc(100vw - 24px));
}
.downloads-tray {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dl-card {
  padding: 11px 12px;
  border-radius: 12px;
  background: #1b1d22;
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dl-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dl-card-head strong {
  font-size: 13.5px;
  color: #f4f5f8;
}
.dl-ver-pill {
  flex: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 800;
  color: #e4ec00;
  background: rgba(228, 236, 0, 0.12);
  border: 1px solid rgba(228, 236, 0, 0.3);
  border-radius: 999px;
  padding: 1px 7px;
}
.dl-card-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: #a4acb8;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.dl-card-desc code {
  color: #e4e7ee;
  font-size: 11.5px;
}
.dl-status-tag {
  font-size: 11px;
  font-weight: 800;
  padding: 1px 6px;
  border-radius: 999px;
}
.dl-status-tag.newer {
  background: rgba(228, 236, 0, 0.18);
  color: #e4ec00;
}
.dl-status-tag.latest {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
.dl-status-tag.checking,
.dl-status-tag.muted {
  background: rgba(255, 255, 255, 0.08);
  color: #9ba1ac;
}
.dl-card-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dl-primary-btn,
.dl-secondary-btn {
  flex: 1;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 800;
  cursor: pointer;
}
.dl-primary-btn {
  background: #272b34;
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #f4f5f8;
}
.dl-primary-btn.highlight {
  background: #008cff;
  border-color: #008cff;
  color: #ffffff;
}
.dl-primary-btn.highlight:hover {
  background: #1a98ff;
}
.dl-secondary-btn {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #e4e7ee;
}
.dl-secondary-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
.dl-recheck-btn {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #d2d7e0;
  font-size: 14px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dl-recheck-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}
.dl-install-tip {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: #7c8390;
}

/* Browser Side Panel (?embed=sidepanel) compact overrides */
.zzz-app.is-sidepanel .zzz-topbar {
  padding: 10px 10px 0;
  justify-content: flex-end;
}
.zzz-app.is-sidepanel .zzz-bottom-hud {
  padding: 0 10px 10px;
}
.zzz-app.is-sidepanel .zzz-popover {
  right: 10px;
  top: 52px;
}
@media (max-width: 440px) {
  .zzz-app.is-sidepanel .zzz-popover {
    left: 10px;
    width: auto;
    max-width: none;
  }
}
.sidepanel-video-dock {
  position: fixed;
  left: 10px;
  right: 10px;
  bottom: 62px;
  z-index: 42;
  padding: 8px 10px 9px;
  border-radius: 12px;
  background: rgba(14, 16, 20, 0.92);
  border: 1px solid rgba(228, 236, 0, 0.42);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(10px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sidepanel-video-dock.is-free-browse {
  cursor: pointer;
  border-color: rgba(255, 255, 255, 0.22);
}
.spv-refocus {
  flex: none;
  padding: 1px 6px;
  border-radius: 99px;
  background: rgba(228, 236, 0, 0.16);
  border: 1px solid rgba(228, 236, 0, 0.45);
  color: #f3f76c;
  font-size: 10.5px;
  font-weight: 800;
}
.spv-row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.spv-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 800;
  color: #f3f5f8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.spv-time {
  flex: none;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #b7beca;
}
.spv-bar {
  height: 4px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.spv-bar-fill {
  height: 100%;
  border-radius: 99px;
  background: linear-gradient(90deg, #92c908, #f7e70a);
  transition: width 160ms linear;
}
</style>
