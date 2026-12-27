<template>
  <div class="zzz-app" :class="{ 'is-mobile': isMobile }" @click="closeGlobalDropdown">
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

    <!-- TOP HUD BAR -->
    <header class="zzz-topbar">
      <!-- Left: Clean ZZZ Map Title + English Subtitle -->
      <div class="zzz-brand-group">
        <div class="brand-titles">
          <h1 class="map-title">黑水基地</h1>
          <div class="map-subtitle">DARKWATER RESEARCH CENTER</div>
        </div>
      </div>

      <!-- Right: Authentic ZZZ Gray-Bezel / Deep-Black Core Capsule Buttons -->
      <div class="zzz-top-actions">
        <button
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
        v-if="detailCard"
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
            <!-- Tactical Blueprint Banner -->
            <div class="card-banner">
              <div class="banner-grid-bg"></div>
              <div class="banner-top-row">
                <span class="banner-badge" :style="{ background: detailCard.color, color: detailCard.fgColor }">
                  {{ detailCard.badge }}
                </span>
                <span class="banner-verify" :class="verificationTone(detailCard.verification)">
                  {{ verificationLabel(detailCard.verification) }}
                </span>
              </div>
              <div class="banner-loc">{{ detailCard.subtitle }}</div>
            </div>

            <!-- Recessed Status Strip (matches '前往开启总控电闸 · 底层   0/1') -->
            <div class="card-status-strip">
              <span class="strip-label">
                {{ detailCard.floor }}F · {{ sublayerDisplayName(detailCard.sublayerId) }}
              </span>
              <span v-if="detailCard.trackableId" class="strip-count" :class="{ done: localCheckedIds.has(detailCard.trackableId) }">
                {{ localCheckedIds.has(detailCard.trackableId) ? '1/1' : '0/1' }}
              </span>
              <span v-else class="strip-count">INFO</span>
            </div>

            <!-- Dark Matte Info Canvas with Subtle Watermark -->
            <div class="card-body">
              <div class="card-watermark" aria-hidden="true">DARKWATER</div>

              <p class="card-desc">
                <span v-if="detailCard.note">{{ detailCard.note }}</span>
                <span v-else>
                  黑水基地 <b class="hl-amber">{{ detailCard.floor }}F {{ sublayerDisplayName(detailCard.sublayerId) }}</b> 区域战术点位，可直接设为路线节点或生成双端分享链接。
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

              <!-- Quick Route & Manual Camera Focus Controls -->
              <div class="card-mini-grid">
                <button v-if="bundle && bundle.navgraph.nodes.length >= 2" class="card-mini-btn" @click="setAsRouteEndpoint('from')">
                  设为起点
                </button>
                <button v-if="bundle && bundle.navgraph.nodes.length >= 2" class="card-mini-btn" @click="setAsRouteEndpoint('to')">
                  设为终点
                </button>
                <button class="card-mini-btn" @click="focusCurrentDetail">聚焦镜头</button>
                <button class="card-mini-btn" @click="copyDetailShareLink">复制链接</button>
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

          <!-- Bottom Primary Action Dock (matches '停止追踪' centered dark-core button) -->
          <div class="card-footer">
            <button
              v-if="detailCard.trackableId"
              class="zzz-btn card-primary-pill"
              :class="{ accent: localCheckedIds.has(detailCard.trackableId) }"
              @click="toggleLocalChecked(detailCard.trackableId)"
            >
              {{ localCheckedIds.has(detailCard.trackableId) ? '✓ 已标记完成（取消）' : '标记本局已完成' }}
            </button>
            <button v-else class="zzz-btn card-primary-pill" @click="copyDetailShareLink">
              复制此目标分享链接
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

    <!-- LEGEND & FILTER POPOVER (Official ZZZ 图例详情 Dark Tray + Capsule List Architecture) -->
    <transition name="zzz-pop">
      <section v-if="legendOpen" class="zzz-popover zzz-legend-shell" @click.stop>
        <div class="legend-top-bar">
          <span>图例详情</span>
          <button class="zzz-red-x" @click="legendOpen = false" aria-label="关闭图例" title="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
              <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
            </svg>
          </button>
        </div>

        <div class="legend-tray">
          <div class="pop-sec">
            <div class="pop-sec-head"><span>快捷显示预设</span></div>
            <div class="preset-row">
              <button class="preset-btn" :class="{ active: activeMarkerPreset === 'clean' }" @click="applyMarkerPreset('clean')">
                清爽默认
              </button>
              <button class="preset-btn" :class="{ active: activeMarkerPreset === 'tactical' }" @click="applyMarkerPreset('tactical')">
                战术 Boss
              </button>
              <button class="preset-btn" :class="{ active: activeMarkerPreset === 'loot' }" @click="applyMarkerPreset('loot')">
                全物资
              </button>
            </div>
          </div>

          <div class="pop-sec">
            <div class="pop-sec-head">
              <span>战术点位（点击开关）</span>
              <button class="text-action" @click="toggleAllTactical">全选/隐藏</button>
            </div>
            <div class="legend-capsule-list">
              <button
                v-for="f in tacticalFilterList"
                :key="f.key"
                class="legend-capsule"
                :class="{ off: !tacticalFilters[f.key] }"
                @click="toggleTacticalFilter(f.key)"
              >
                <img :src="iconUrl(f.iconKey)" :alt="f.label" class="leg-cap-img" />
                <span class="leg-cap-name">{{ f.label }}</span>
                <span class="leg-cap-cnt">{{ tacticalCounts[f.key] ?? 0 }}</span>
              </button>
            </div>
          </div>

          <div class="pop-sec">
            <div class="pop-sec-head">
              <span>四类物资（167 独立坐标点）</span>
              <button class="text-action" @click="toggleAllLoot">{{ anyLootVisible ? '隐藏' : '显示' }}</button>
            </div>
            <div class="legend-capsule-list">
              <button
                v-for="(lt, idx) in lootTypeDefs"
                :key="lt.key"
                class="legend-capsule"
                :class="{ off: !lootFilters[idx] }"
                @click="toggleLootFilter(idx)"
              >
                <img :src="iconUrl(lt.iconKey)" :alt="lt.name" class="leg-cap-img" />
                <span class="leg-cap-name">{{ lt.name }}</span>
                <span class="leg-cap-cnt">{{ lootCounts[idx] ?? 0 }}</span>
              </button>
            </div>
          </div>

          <div class="pop-sec">
            <div class="pop-sec-head"><span>场景建筑与设施</span></div>
            <div class="toggle-chip-grid">
              <button class="tgl-chip" :class="{ on: viewOpts.showRedRooms }" @click="toggleViewOpt('showRedRooms')">
                <i class="sw-box" style="background: #ad3d40"></i>门禁红房
              </button>
              <button class="tgl-chip" :class="{ on: viewOpts.showGateLights }" @click="toggleViewOpt('showGateLights')">
                <i class="sw-box" style="background: #35e8ee"></i>闸口指示灯
              </button>
              <button class="tgl-chip" :class="{ on: showElevatorPins }" @click="toggleElevatorPins">
                <img :src="iconUrl('elevator')" alt="电梯" class="mini-inline-ico" />电梯图标
              </button>
              <button
                class="tgl-chip"
                :class="{ on: viewOpts.showUnverifiedArcs }"
                @click="toggleViewOpt('showUnverifiedArcs')"
              >
                <i class="sw-box" style="background: #5c5f66"></i>2F 弧线(待验)
              </button>
            </div>
          </div>
        </div>
      </section>
    </transition>

    <!-- ROUTE PLANNER POPOVER (Unified ZZZ Dark Hardware Shell) -->
    <transition name="zzz-pop">
      <section v-if="routeOpen && bundle" class="zzz-popover zzz-legend-shell route-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>战术路线规划</span>
          <button class="zzz-red-x" @click="routeOpen = false" aria-label="关闭路线规划" title="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
              <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
            </svg>
          </button>
        </div>

        <div class="legend-tray route-tray" @scroll="closeGlobalDropdown">
          <div class="field-group">
            <label>起点房间 / 站点</label>
            <div class="zzz-dd-wrap full-width">
              <button
                class="zzz-dd-trigger full-width"
                :class="{ open: openDropdownKey === 'routeFrom' }"
                @click.stop="openRouteNodeDropdown('from', $event)"
                aria-haspopup="listbox"
                :aria-expanded="openDropdownKey === 'routeFrom'"
              >
                <span class="dd-val-wrap">
                  <span v-if="routeFromNode" class="dd-floor-tag">{{ routeFromNode.floor }}F</span>
                  <span class="dd-val truncate">{{ routeFromNode?.label ?? '请选择起点' }}</span>
                </span>
                <svg class="dd-caret" :class="{ open: openDropdownKey === 'routeFrom' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                </svg>
              </button>
            </div>
          </div>

          <div class="field-group">
            <label>终点房间 / 站点</label>
            <div class="zzz-dd-wrap full-width">
              <button
                class="zzz-dd-trigger full-width"
                :class="{ open: openDropdownKey === 'routeTo' }"
                @click.stop="openRouteNodeDropdown('to', $event)"
                aria-haspopup="listbox"
                :aria-expanded="openDropdownKey === 'routeTo'"
              >
                <span class="dd-val-wrap">
                  <span v-if="routeToNode" class="dd-floor-tag">{{ routeToNode.floor }}F</span>
                  <span class="dd-val truncate">{{ routeToNode?.label ?? '请选择终点' }}</span>
                </span>
                <svg class="dd-caret" :class="{ open: openDropdownKey === 'routeTo' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                </svg>
              </button>
            </div>
          </div>

          <div class="setting-row">
            <span class="set-cap-text">
              <strong>1F 总控电闸</strong>
              <small>解锁 1F ↔ 2F 跨层电梯</small>
            </span>
            <div class="zzz-dd-wrap">
              <button
                class="zzz-dd-trigger"
                :class="{ open: openDropdownKey === 'powerSwitch' }"
                @click.stop="openBooleanDropdown('powerSwitch', powerSwitchUnlocked, $event, setPowerSwitchUnlocked)"
                aria-haspopup="listbox"
                :aria-expanded="openDropdownKey === 'powerSwitch'"
              >
                <span class="dd-val">{{ powerSwitchUnlocked ? '开启' : '关闭' }}</span>
                <svg class="dd-caret" :class="{ open: openDropdownKey === 'powerSwitch' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                </svg>
              </button>
            </div>
          </div>

          <div class="btn-pair">
            <button class="zzz-btn primary" @click="computeRoute">生成动态路线</button>
            <button class="zzz-btn" @click="clearRoute">清除</button>
          </div>

          <div v-if="routeResult" class="route-box">
            <template v-if="routeResult.reachable">
              <div class="route-ok">
                路径可达 · 总距离代价 <strong>{{ routeResult.totalCost }}</strong>
                <span v-if="routeResult.hasEstimatedCost">（含电梯估算）</span>
              </div>
              <ol class="route-list">
                <li v-for="(seg, i) in routeResult.segments" :key="seg.edgeId + i">
                  <span v-if="seg.crossFloorStage === 'enter-transfer-exit'" class="step-tag cyan">跨层电梯</span>
                  <span v-else-if="seg.kind === 'elevator'" class="step-tag yellow">层内升降</span>
                  <span v-else class="step-tag">步行/阶梯</span>
                  <span>
                    <template v-if="seg.crossFloorStage === 'enter-transfer-exit'">
                      {{ seg.floorFrom }}F → {{ seg.floorTo }}F（进入 → 换层 → 出梯）
                    </template>
                    <template v-else-if="seg.kind === 'elevator'">
                      {{ sublayerDisplayName(seg.sublayerFrom) }} → {{ sublayerDisplayName(seg.sublayerTo) }}
                    </template>
                    <template v-else>
                      {{ seg.floorFrom }}F {{ sublayerDisplayName(seg.sublayerFrom) }}（{{ seg.cost }}）
                    </template>
                  </span>
                </li>
              </ol>
            </template>
            <template v-else>
              <div class="route-err">
                {{ routeResult.reason === 'blocked_by_gate' ? '受门禁 / 电闸条件限制，暂不可达' : '当前已核验范围内无连通路径' }}
              </div>
              <div v-for="g in routeResult.missingGates" :key="g" class="route-hint">缺少条件：{{ g }}</div>
            </template>
          </div>
        </div>
      </section>
    </transition>

    <!-- SETTINGS & DEVELOPER MODE POPOVER (Unified ZZZ Dark Hardware Shell) -->
    <transition name="zzz-pop">
      <section v-if="settingsOpen" class="zzz-popover zzz-legend-shell settings-popover" @click.stop="closeGlobalDropdown">
        <div class="legend-top-bar">
          <span>显示与系统设置</span>
          <button class="zzz-red-x" @click="settingsOpen = false" aria-label="关闭设置" title="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
              <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
            </svg>
          </button>
        </div>

        <div class="legend-tray settings-tray" @scroll="closeGlobalDropdown">
          <div class="pop-sec">
            <div class="pop-sec-head"><span>建筑模型外观</span></div>
            <div class="setting-capsule-list">
              <div
                v-for="row in displaySettingRows"
                :key="row.key"
                class="setting-row"
              >
                <span class="set-cap-text">
                  <strong>{{ row.label }}</strong>
                  <small v-if="row.desc">{{ row.desc }}</small>
                </span>
                <div class="zzz-dd-wrap">
                  <button
                    class="zzz-dd-trigger"
                    :class="{ open: openDropdownKey === row.key }"
                    @click.stop="openBooleanDropdown(row.key, viewOpts[row.key], $event, (v) => setDisplaySetting(row.key, v))"
                    aria-haspopup="listbox"
                    :aria-expanded="openDropdownKey === row.key"
                  >
                    <span class="dd-val">{{ viewOpts[row.key] ? '开启' : '关闭' }}</span>
                    <svg class="dd-caret" :class="{ open: openDropdownKey === row.key }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="pop-sec dev-switch-sec">
            <div class="setting-row dev-row">
              <span class="set-cap-text">
                <strong class="dev-label">开发者模式</strong>
                <small>版本、位姿回放、坐标与性能监控</small>
              </span>
              <div class="zzz-dd-wrap">
                <button
                  class="zzz-dd-trigger"
                  :class="{ open: openDropdownKey === 'devMode' }"
                  @click.stop="openBooleanDropdown('devMode', devMode, $event, setDevMode)"
                  aria-haspopup="listbox"
                  :aria-expanded="openDropdownKey === 'devMode'"
                >
                  <span class="dd-val">{{ devMode ? '开启' : '关闭' }}</span>
                  <svg class="dd-caret" :class="{ open: openDropdownKey === 'devMode' }" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M8 11.8a1 1 0 0 1-.84-.46l-4.6-7.1A1 1 0 0 1 3.4 2.7h9.2a1 1 0 0 1 .84 1.54l-4.6 7.1a1 1 0 0 1-.84.46Z" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <!-- Developer Console Section (hidden from ordinary players unless enabled) -->
          <div v-if="devMode" class="dev-console-body">
            <div class="perf-strip">
              <div><span>FPS</span><strong>{{ perfStats.fps }}</strong></div>
              <div><span>帧耗时</span><strong>{{ perfStats.frameMs }}ms</strong></div>
              <div><span>DrawCalls</span><strong>{{ perfStats.drawCalls }}</strong></div>
              <div><span>三角面</span><strong>{{ Math.round(perfStats.triangles / 1000) }}k</strong></div>
            </div>

            <div class="dev-ver-box">
              <div class="dev-ver-line">
                <span>当前包版本</span>
                <code>{{ activeVersion }}</code>
              </div>
              <p class="dev-status-text">{{ syncStatusNote }}</p>
              <div class="dev-btn-grid">
                <button class="zzz-btn mini" :class="{ accent: activeVersion === 'v1.0.0' }" @click="switchVersion('v1.0.0')">
                  v1.0.0 基线
                </button>
                <button
                  class="zzz-btn mini"
                  :class="{ accent: activeVersion === 'v1.0.1-test' }"
                  @click="switchVersion('v1.0.1-test')"
                >
                  v1.0.1-test
                </button>
                <button class="zzz-btn mini" :class="{ accent: replayOpen }" @click="toggleReplayPanel">
                  位姿回放器
                </button>
                <button class="zzz-btn mini danger" @click="simulateCorruptUpdate">篡改回退测试</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </transition>

    <!-- SHARE LINK MODAL (Unified ZZZ Dark Hardware Shell) -->
    <transition name="zzz-pop">
      <section v-if="shareModalOpen" class="zzz-popover zzz-legend-shell share-popover" @click.stop>
        <div class="legend-top-bar">
          <span>分享战术视角</span>
          <button class="zzz-red-x" @click="shareModalOpen = false" aria-label="关闭分享" title="关闭">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">
              <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
            </svg>
          </button>
        </div>

        <div class="legend-tray">
          <p class="share-desc">
            Web 与桌面客户端互通。链接仅编码楼层、分层与目标稳定 ID，不包含实时定位坐标或本机采集进度。
          </p>
          <input
            class="share-url-input"
            :value="shareUrlText"
            readonly
            @focus="($event.target as HTMLInputElement).select()"
          />
          <button class="zzz-btn primary" @click="copyShareText">
            {{ copiedNotice ? '✓ 已复制到剪贴板' : '复制分享链接' }}
          </button>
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
          <div class="replay-tag">纯模拟回放样本（demo-1）· 不读取游戏进程与屏幕</div>
          <div class="btn-pair four">
            <button class="zzz-btn mini primary" @click="loadDemoReplay">载入</button>
            <button class="zzz-btn mini" @click="toggleReplayPlay" :disabled="replayEvents.length === 0">
              {{ replayPlaying ? '暂停' : '播放' }}
            </button>
            <button class="zzz-btn mini" @click="stepReplay(-1)" :disabled="replayIdx <= 0">上帧</button>
            <button class="zzz-btn mini" @click="stepReplay(1)" :disabled="replayIdx >= replayEvents.length - 1">
              下帧
            </button>
          </div>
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

    <!-- BOTTOM HUD BAR (Bottom-Left Floor & View Drop-Ups + Center Official Zoom Bar + Bottom-Right Reset/Compass) -->
    <footer class="zzz-bottom-hud">
      <!-- Bottom-Left: Official Mouse Hints + Compact Floor Drop-Up + View Mode Drop-Up -->
      <div class="bottom-left-group" @click.stop>
        <div v-if="!isMobile && !floorMenuOpen && !viewMenuOpen" class="gesture-hints">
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

      <!-- Bottom-Center: Official Floating ZZZ Zoom Slider Bar (No Outer Dock Box) -->
      <div class="bottom-center-group">
        <div class="zzz-zoom-bar">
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
      <div class="bottom-right-group">
        <button class="zzz-circle-btn" @click="fitView" title="复位全图视角">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button class="zzz-compass-btn" @click="setPreset('north')" title="点击正北朝上">
          <svg viewBox="-36 -36 72 72" :style="{ transform: `rotate(${compassDeg}deg)` }">
            <circle cx="0" cy="0" r="30" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5" />
            <text x="0" y="-19" fill="#e4ec00" font-size="11" font-weight="900" text-anchor="middle">N</text>
            <path fill="#e4ec00" d="M0 -15 L5.5 2 L0 -1 L-5.5 2 Z" />
            <path fill="#7a7e86" d="M0 15 L5 3 L0 1 L-5 3 Z" />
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
  PoseSessionController,
  decodeShareUrl,
  encodeShareUrl,
  findRoute,
  loadVerifiedBundle,
  parsePoseJsonl,
  trySwitchBundleVersion,
  type LinkEndpoint,
  type MapBundle,
  type MapLabel,
  type MapLink,
  type PoseSessionState,
  type RouteResult,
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

let engine: ThreeMapEngine | null = null;
let fallback2d: Canvas2DFallback | null = null;
let poseController: PoseSessionController | null = null;
let replayTimer: number | null = null;
let toastTimer: number | null = null;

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
  showWalls: false,
  showLinks: true,
  showUnverifiedArcs: true,
  showRedRooms: true,
  showGrid: true,
  showGateLights: true,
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
const shareModalOpen = ref(false);
const floorMenuOpen = ref(false);
const viewMenuOpen = ref(false);
const replayOpen = ref(false);
const detailCollapsed = ref(false);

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

type DisplaySettingKey = "showWalls" | "showBase" | "showGrid" | "xrayMode" | "showZoneLabels";
const displaySettingRows: Array<{ key: DisplaySettingKey; label: string; desc?: string }> = [
  { key: "showWalls", label: "可行走面矮边围栏", desc: "默认关闭还原游戏原版" },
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

function openBooleanDropdown(
  key: string,
  current: boolean,
  ev: MouseEvent,
  onPick: (value: boolean) => void
): void {
  openGlobalDropdown(
    key,
    ev,
    "default",
    [
      { value: "false", label: "关闭", active: !current },
      { value: "true", label: "开启", active: current },
    ],
    (v) => onPick(v === "true")
  );
}

function openRouteNodeDropdown(side: "from" | "to", ev: MouseEvent): void {
  if (!bundle.value) return;
  const currentId = side === "from" ? routeFromId.value : routeToId.value;
  openGlobalDropdown(
    side === "from" ? "routeFrom" : "routeTo",
    ev,
    "list",
    bundle.value.navgraph.nodes.map((n) => ({
      value: n.id,
      label: n.label,
      subTag: `${n.floor}F`,
      active: currentId === n.id,
    })),
    (nodeId) => selectRouteNode(side, nodeId)
  );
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

function setPowerSwitchUnlocked(value: boolean): void {
  powerSwitchUnlocked.value = value;
}

function selectRouteNode(side: "from" | "to", nodeId: string): void {
  if (side === "from") routeFromId.value = nodeId;
  else routeToId.value = nodeId;
}

const routeFromNode = computed(() => bundle.value?.navgraph.nodes.find((n) => n.id === routeFromId.value) ?? null);
const routeToNode = computed(() => bundle.value?.navgraph.nodes.find((n) => n.id === routeToId.value) ?? null);

const cameraModeOptions: Array<{ id: CameraMode; label: string; short: string; tag: string }> = [
  { id: "diorama", label: "沙盘模式", short: "沙盘", tag: "3D" },
  { id: "tactical", label: "战术俯视", short: "战术", tag: "TOP" },
  { id: "free", label: "自由立体", short: "自由", tag: "360°" },
];
const activeCameraModeLabel = computed(() => {
  return cameraModeOptions.find((m) => m.id === cameraMode.value)?.short ?? "沙盘";
});

const shareUrlText = ref("");
const copiedNotice = ref(false);

// Filters using exact pixel-identical 3D map icon assets
const tacticalFilterList: Array<{ key: TacticalCategory; label: string; iconKey: MarkerIconKey }> = [
  { key: "power_switch", label: "总控电闸", iconKey: "power_switch" },
  { key: "keycard", label: "门禁 / 房卡", iconKey: "keycard" },
  { key: "extraction", label: "撤离锚点", iconKey: "extraction" },
  { key: "event_pillar", label: "常规事件", iconKey: "event_pillar" },
  { key: "boss", label: "终结之役 / Boss", iconKey: "boss" },
];

// Default to clean game-like density: only essential landmarks shown; Bosses & 167 loot items toggleable on demand
const tacticalFilters = reactive<Record<string, boolean>>({
  boss: false,
  keycard: true,
  power_switch: true,
  event_pillar: true,
  extraction: true,
});

const lootTypeDefs: Array<{ key: string; name: string; color: string; iconKey: MarkerIconKey }> = [
  { key: "elec_safe", name: "电子保险箱", color: "#ffa224", iconKey: "loot_0" },
  { key: "mech_safe", name: "机械保险箱", color: "#f03e22", iconKey: "loot_1" },
  { key: "data_case", name: "数据机箱", color: "#ebedf0", iconKey: "loot_2" },
  { key: "storage_rack", name: "存盘机柜", color: "#b8bcc4", iconKey: "loot_3" },
];
const lootFilters = reactive<boolean[]>([false, false, false, false]);

const activeMarkerPreset = computed<"clean" | "tactical" | "loot" | "custom">(() => {
  const allLoot = lootFilters.every(Boolean);
  const noLoot = lootFilters.every((x) => !x);
  if (
    noLoot &&
    !tacticalFilters.boss &&
    tacticalFilters.keycard &&
    tacticalFilters.power_switch &&
    tacticalFilters.event_pillar &&
    tacticalFilters.extraction &&
    !showElevatorPins.value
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

function applyMarkerPreset(preset: "clean" | "tactical" | "loot"): void {
  if (preset === "clean") {
    tacticalFilters.boss = false;
    tacticalFilters.keycard = true;
    tacticalFilters.power_switch = true;
    tacticalFilters.event_pillar = true;
    tacticalFilters.extraction = true;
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
    for (let i = 0; i < lootFilters.length; i++) lootFilters[i] = true;
    showElevatorPins.value = false;
  }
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
  link?: MapLink;
  trackableId?: string;
}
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

// Route state
const routeFromId = ref("");
const routeToId = ref("");
const powerSwitchUnlocked = ref(false);
const routeResult = ref<RouteResult | null>(null);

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
  if (showElevatorPins.value && viewOpts.showLinks) {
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

  // 3. Individual unclustered resource / loot items at exact 3D coordinates (natural overlap allowed!)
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
      title: `${it.lootTypeName} · ${it.roomName}`,
      subtitle: `物资编号 ${it.gameId}`,
      floor: it.floor,
      sublayerId: it.sublayerId,
      surfaceId: it.surfaceId,
      pos: it.position,
      source: it.source,
      verification: it.verification,
      note: it.spawnCondition,
      trackableId: it.id,
    };
    items.push({
      id: it.id,
      iconKey,
      floor: it.floor,
      sublayerId: it.sublayerId,
      pos: it.position,
      label: `${it.lootTypeName} · ${it.roomName}`,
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

function verificationLabel(v: string): string {
  switch (v) {
    case "baseline-html":
      return "基线几何";
    case "visual-confirmed-mechanism-pending":
      return "已确认存在 · 机制待验";
    case "unverified":
      return "待核验";
    case "community-ref":
      return "社区战术参考";
    case "exact-world-coord":
      return "精确实景坐标";
    default:
      return v;
  }
}

function verificationTone(v: string): string {
  if (v === "visual-confirmed-mechanism-pending" || v === "unverified") return "warn";
  if (v === "baseline-html" || v === "exact-world-coord") return "ok";
  return "";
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
    badge = isNoFrag ? "单质目标（可选）" : isLower ? "终结之役（下层·必打）" : "终结之役（必打）";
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
    badge = "常规事件";
    iconKey = "event_pillar";
  } else if (tf.category === "extraction") {
    color = "#5cf048";
    fgColor = "#0d1a0d";
    badge = "撤离锚点";
    iconKey = "extraction";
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
    trackableId: tf.id,
  };
}

function linkToCard(link: MapLink): DetailCard {
  const isArc = link.kind === "unverified_arc";
  return {
    id: link.id,
    badge: isArc
      ? "实验层弧线（已确认·机制待验）"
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
  shareModalOpen.value = false;
  floorMenuOpen.value = false;
  viewMenuOpen.value = false;
  closeGlobalDropdown();
}

function toggleFloorMenu(): void {
  floorMenuOpen.value = !floorMenuOpen.value;
  viewMenuOpen.value = false;
  legendOpen.value = false;
  settingsOpen.value = false;
  shareModalOpen.value = false;
  closeGlobalDropdown();
}

function toggleViewMenu(): void {
  viewMenuOpen.value = !viewMenuOpen.value;
  floorMenuOpen.value = false;
  legendOpen.value = false;
  settingsOpen.value = false;
  shareModalOpen.value = false;
  closeGlobalDropdown();
}

function selectFloorFromMenu(f: 0 | 1 | 2 | 3): void {
  selectFloor(f);
  floorMenuOpen.value = false;
}

function selectCameraModeFromMenu(mode: CameraMode): void {
  switchCameraMode(mode);
  viewMenuOpen.value = false;
}

function togglePanel(which: "route" | "legend" | "settings"): void {
  const nextRoute = which === "route" ? !routeOpen.value : false;
  const nextLegend = which === "legend" ? !legendOpen.value : false;
  const nextSettings = which === "settings" ? !settingsOpen.value : false;
  routeOpen.value = nextRoute;
  legendOpen.value = nextLegend;
  settingsOpen.value = nextSettings;
  shareModalOpen.value = false;
  floorMenuOpen.value = false;
  viewMenuOpen.value = false;
  closeGlobalDropdown();
  if ((nextRoute || nextLegend || nextSettings) && detailCard.value) {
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
  if (changed) triggerFloorToast(f);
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

function toggleViewOpt(key: "showRedRooms" | "showGateLights" | "showLinks" | "showUnverifiedArcs"): void {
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
  updateProjectedPins();
}

function toggleAllTactical(): void {
  const anyOn = Object.values(tacticalFilters).some(Boolean);
  for (const k of Object.keys(tacticalFilters)) tacticalFilters[k] = !anyOn;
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

function findNearestNavNodeId(floor: number, pos: Vec3): string | null {
  if (!bundle.value) return null;
  const candidates = bundle.value.navgraph.nodes.filter((n) => n.floor === floor);
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestD = Infinity;
  for (const n of candidates) {
    const d = Math.hypot(n.position.x - pos.x, n.position.z - pos.z) + Math.abs(n.position.y - pos.y) * 1.5;
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best.id;
}

function setAsRouteEndpoint(side: "from" | "to"): void {
  if (!detailCard.value) return;
  const nearest = findNearestNavNodeId(detailCard.value.floor, detailCard.value.pos);
  if (!nearest) return;
  if (side === "from") routeFromId.value = nearest;
  else routeToId.value = nearest;
  routeOpen.value = true;
  legendOpen.value = false;
  settingsOpen.value = false;
  if (routeFromId.value && routeToId.value && routeFromId.value !== routeToId.value) {
    computeRoute();
  }
}

function openShareModal(): void {
  const base = window.location.origin + window.location.pathname;
  shareUrlText.value = encodeShareUrl(
    {
      mapId: "blackwater",
      mapVersion: activeVersion.value,
      floor: activeFloor.value === 0 ? 2 : activeFloor.value,
      layer: activeSublayer.value ?? undefined,
      poi: selectedId.value ?? undefined,
    },
    base,
    "hash"
  );
  copiedNotice.value = false;
  closeTransientPopovers();
  shareModalOpen.value = true;
}

function copyDetailShareLink(): void {
  openShareModal();
  copyShareText();
}

async function copyShareText(): Promise<void> {
  try {
    await navigator.clipboard.writeText(shareUrlText.value);
    copiedNotice.value = true;
  } catch {
    copiedNotice.value = false;
  }
}

function computeRoute(): void {
  if (!bundle.value || !routeFromId.value || !routeToId.value) return;
  const unlocked = new Set<string>();
  if (powerSwitchUnlocked.value) unlocked.add("f1-switch-1");
  routeResult.value = findRoute(bundle.value.navgraph, routeFromId.value, routeToId.value, {
    unlockedFeatureIds: unlocked,
  });
  engine?.renderRoute(routeResult.value);
}

function clearRoute(): void {
  routeResult.value = null;
  engine?.renderRoute(null);
}

async function applyLoadedBundle(nextBundle: MapBundle, initialTargetPoi?: string): Promise<void> {
  bundle.value = nextBundle;
  activeVersion.value = nextBundle.manifest.mapVersion;
  poseController = new PoseSessionController(nextBundle);
  poseState.value = poseController.getState();
  routeResult.value = null;

  if (nextBundle.navgraph.nodes.length >= 2) {
    const r6 = nextBundle.navgraph.nodes.find((n) => n.label === "研究区 · 6 区");
    const r2 = nextBundle.navgraph.nodes.find((n) => n.label === "研究区 · 2 区");
    routeFromId.value = r6?.id ?? nextBundle.navgraph.nodes[0].id;
    routeToId.value = r2?.id ?? nextBundle.navgraph.nodes[1].id;
  }

  engine?.loadBundle(nextBundle);
  fallback2d?.loadBundle(nextBundle);

  const defaultFloor = 1 as const;
  activeFloor.value = defaultFloor;
  activeSublayer.value = null;
  engine?.setFloorAndSublayer(defaultFloor, null, true);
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
      title: `${it.lootTypeName} · ${it.roomName}`,
      subtitle: `物资编号 ${it.gameId}`,
      floor: it.floor,
      sublayerId: it.sublayerId,
      surfaceId: it.surfaceId,
      pos: it.position,
      source: it.source,
      verification: it.verification,
      note: it.spawnCondition,
      trackableId: it.id,
    };
    detailCollapsed.value = false;
    engine?.setSelectedTarget({
      id: it.id,
      floor: it.floor,
      sublayerId: it.sublayerId,
      pos: it.position,
      color: 0xe4ec00,
      label: `${it.lootTypeName} · ${it.roomName}`,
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

async function simulateCorruptUpdate(): Promise<void> {
  if (!bundle.value) return;
  const tamperedFetch = async (rel: string): Promise<Uint8Array> => {
    const raw = await props.adapter.fetchMapBytes(rel);
    if (rel.endsWith("features.json")) {
      const copy = new Uint8Array(raw);
      copy[0] ^= 0xff;
      return copy;
    }
    return raw;
  };
  const outcome = await trySwitchBundleVersion(
    bundle.value,
    "v1.0.1-test",
    tamperedFetch,
    props.adapter.sha256Hex
  );
  syncStatusNote.value = outcome.statusNote;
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
  replayOpen.value = true;
  jumpToReplayIndex(0);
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
  isMobile.value = window.innerWidth <= 820;
  closeGlobalDropdown();
  engine?.resize();
  fallback2d?.render();
  updateProjectedPins();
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
  isMobile.value = window.innerWidth <= 820;
  window.addEventListener("resize", handleResize);
  window.addEventListener("hashchange", handleHashChange);

  const stage = stageRef.value!;
  if (ThreeMapEngine.isWebGLAvailable()) {
    engine = new ThreeMapEngine(stage, {
      onCameraChange: (cam) => {
        cameraZoom.value = cam.zoom;
        cameraMode.value = cam.mode;
        compassDeg.value = Math.round((cam.azimuth * 180) / Math.PI);
      },
      onMarkerPick: (markerId) => selectMarkerById(markerId),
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
          subtitle: "点击下方按钮可基于该区域规划路线或分享位置",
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
    if (shareInit.floor) selectFloor(shareInit.floor, !shareInit.poi);
    if (shareInit.layer) selectSublayer(shareInit.layer, false);
    if (shareInit.poi) locatePoiById(shareInit.poi);
  } else {
    syncStatusNote.value = `加载失败：${res.error}`;
  }
});

watch([routeOpen, settingsOpen, replayOpen], () => {
  closeGlobalDropdown();
});

watch(replayOpen, (open) => {
  if (open) setTimeout(drawSimulatedMinimapCrop, 50);
});

onBeforeUnmount(() => {
  stopReplayPlay();
  if (toastTimer !== null) clearTimeout(toastTimer);
  window.removeEventListener("resize", handleResize);
  window.removeEventListener("hashchange", handleHashChange);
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

/* Signature ZZZ Decoupled Motion:
 * 1) zzz-accent-breathe: Continuous non-stop Acid-Lime (#9EC900) <-> Vivid Gold (#FFE400) color flow on ALL active highlights
 * 2) zzz-key-swell: Selective backplate scale pulse with a calm rest pause ONLY on high-priority focal/CTA highlights & hovered key triggers
 */
@keyframes zzz-accent-breathe {
  0%, 100% {
    background-color: #9ec900;
    box-shadow: 0 2px 10px rgba(158, 201, 0, 0.24);
  }
  50% {
    background-color: #ffe400;
    box-shadow: 0 4px 16px rgba(255, 228, 0, 0.42);
  }
}
@keyframes zzz-key-swell {
  0% {
    transform: scale(1, 1);
  }
  18% {
    transform: scale(1.05, 1.125);
  }
  38% {
    transform: scale(1, 1);
  }
  100% {
    transform: scale(1, 1);
  }
}
@keyframes zzz-rim-breathe {
  0%, 100% {
    border-color: #a6d000;
    box-shadow:
      0 0 0 1.8px #a6d000,
      0 5px 14px rgba(166, 208, 0, 0.24),
      inset 0 0 0 2.2px #070709;
  }
  50% {
    border-color: #ffe400;
    box-shadow:
      0 0 0 2px #ffe400,
      0 6px 20px rgba(255, 228, 0, 0.38),
      inset 0 0 0 2.2px #070709;
  }
}
@keyframes zzz-icon-breathe {
  0%, 100% {
    color: #9ec900;
  }
  50% {
    color: #ffe400;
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
  top: 14px;
  left: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  pointer-events: none;
  z-index: 15;
}
.zzz-topbar > * {
  pointer-events: auto;
}

.zzz-brand-group {
  display: flex;
  align-items: center;
  padding-left: 4px;
}
.brand-titles {
  display: flex;
  flex-direction: column;
}
.map-title {
  margin: 0;
  font-size: 22px;
  font-weight: 900;
  line-height: 1.15;
  color: #ffffff;
  letter-spacing: 0.8px;
  -webkit-text-stroke: 4.5px #121214;
  paint-order: stroke fill;
  text-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
}
.map-subtitle {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #4b4a47;
  margin-top: 2px;
}

/* Authentic ZZZ Action Capsule Buttons (thick gray outer rim #4A4C52 + recessed black seam + pitch-black #0F1012 core) */
.zzz-top-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 18px;
}
.zzz-pill,
.zzz-icon-pill {
  height: 44px;
  border-radius: 999px;
  border: 3.5px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.028) 0 2px, transparent 2px 5px),
    #0e0f11;
  color: #ffffff;
  font-weight: 900;
  font-size: 14.5px;
  letter-spacing: 0.8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  box-shadow:
    0 0 0 1.5px #09090b,
    0 5px 12px rgba(0, 0, 0, 0.34),
    inset 0 0 0 2.2px #070709;
  transition: transform 0.14s ease, border-color 0.14s ease, filter 0.14s ease;
  white-space: nowrap;
}
.zzz-pill {
  min-width: 112px;
  padding: 0 22px 0 6px;
}
.pill-badge {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 2px solid #08080a;
  display: grid;
  place-items: center;
  flex: none;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
.pill-badge svg {
  width: 15px;
  height: 15px;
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
.pill-text {
  flex: 1;
  text-align: center;
}
.pill-text.is-italic {
  font-style: italic;
}
.zzz-icon-pill {
  width: 44px;
  padding: 0;
  text-decoration: none;
  box-sizing: border-box;
}
.zzz-icon-pill svg {
  width: 20px;
  height: 20px;
}
.zzz-pill:hover,
.zzz-icon-pill:hover {
  transform: translateY(-1px);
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
  inset: -2px;
  z-index: -1;
  border-radius: inherit;
  border: 2.5px solid #09090b;
  animation: zzz-accent-breathe 2.4s ease-in-out infinite;
  will-change: transform, background-color;
}
.zzz-pill.active:hover::before,
.zzz-pill.active:focus-visible::before,
.zzz-icon-pill.active:hover::before,
.zzz-icon-pill.active:focus-visible::before {
  animation:
    zzz-accent-breathe 2.4s ease-in-out infinite,
    zzz-key-swell 1.05s cubic-bezier(0.32, 0, 0.22, 1) infinite;
}
.zzz-pill.active .pill-badge {
  background: #101113;
}
.zzz-pill.active .pill-badge svg {
  animation: zzz-icon-breathe 2.1s ease-in-out infinite;
}

/* === RIGHT COLLAPSIBLE DETAIL CARD (Rigid fixed-width slide via GPU transform — zero text reflow) === */
.zzz-detail-drawer {
  position: absolute;
  top: 74px;
  right: 18px;
  width: 344px;
  max-height: calc(100vh - 166px);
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

.card-banner {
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
  position: relative;
  padding: 13px 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 11px;
  min-height: 148px;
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
  padding: 12px 24px 8px;
  display: flex;
  justify-content: center;
}
.card-primary-pill {
  max-width: 240px;
}

.card-screw-bar {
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
  inset: -1px;
  z-index: -1;
  border-radius: inherit;
  border: 2.2px solid #09090b;
  animation:
    zzz-accent-breathe 2.4s ease-in-out infinite,
    zzz-key-swell 1.35s cubic-bezier(0.32, 0, 0.22, 1) infinite;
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
  inset: -2px;
  z-index: -1;
  border-radius: inherit;
  border: 2.2px solid #09090b;
  animation:
    zzz-accent-breathe 2.4s ease-in-out infinite,
    zzz-key-swell 1.05s cubic-bezier(0.32, 0, 0.22, 1) infinite;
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
/* === POPOVERS (Unified ZZZ Hardware Shell for Legend / Route / Settings / Share / Replay) === */
.zzz-popover {
  position: absolute;
  top: 74px;
  right: 18px;
  width: 356px;
  max-height: calc(100vh - 166px);
  z-index: 24;
  display: flex;
  flex-direction: column;
}
.pop-sec {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.pop-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 900;
  color: var(--text-muted);
}
.text-action {
  border: none;
  background: transparent;
  color: var(--accent-lime);
  font-weight: 900;
  font-size: 11.5px;
  cursor: pointer;
}

.preset-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.preset-btn {
  height: 32px;
  border-radius: 999px;
  border: 2px solid #0c0c0e;
  background: var(--ui-card);
  color: #d4d3ce;
  font-size: 12.5px;
  font-weight: 900;
  line-height: 1;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, transform 0.12s ease;
}
.preset-btn:hover {
  background: var(--ui-card-hover);
}
.preset-btn:active {
  transform: scale(0.95);
}
.preset-btn.active {
  position: relative;
  isolation: isolate;
  background: transparent;
  color: #0b0c0e;
  border-color: transparent;
}
.preset-btn.active::before {
  content: "";
  position: absolute;
  inset: -1px;
  z-index: -1;
  border-radius: inherit;
  border: 2px solid #0b0b0d;
  animation: zzz-accent-breathe 2.4s ease-in-out infinite;
  will-change: background-color;
}

/* Official ZZZ Unified Dark Hardware Shell (Top Bar + Mathematically Centered Red SVG X + Recessed Tray) */
.zzz-legend-shell {
  padding: 0;
  width: 356px;
  border-radius: 18px;
  background: #141518;
  border: 2.8px solid #09090b;
  box-shadow:
    0 16px 36px rgba(15, 14, 12, 0.48),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
  overflow: hidden;
  gap: 0;
}
.legend-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #090a0c;
  border-bottom: 2px solid #1e2024;
  font-size: 16px;
  font-weight: 900;
  color: #ffffff;
  letter-spacing: 0.6px;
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
  transition: transform 0.12s ease, filter 0.12s ease;
}
.zzz-red-x svg {
  width: 14px;
  height: 14px;
  display: block;
}
.zzz-red-x:hover {
  filter: brightness(1.1);
}
.zzz-red-x:active {
  transform: scale(0.92);
}
.legend-tray {
  margin: 10px;
  padding: 12px;
  border-radius: 13px;
  background: #0c0d0f;
  border: 1.5px solid #26282e;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  max-height: calc(100vh - 230px);
}

/* Official ZZZ Settings Rows with 开启 / 关闭 Capsule Dropdowns (No Toggle Switches) */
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
  animation: zzz-accent-breathe 2.4s ease-in-out infinite;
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

/* Share Modal */
.share-desc {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
  font-weight: 800;
}
.share-url-input {
  width: 100%;
  box-sizing: border-box;
  height: 36px;
  padding: 0 10px;
  border-radius: 10px;
  border: 2px solid #0b0b0b;
  background: #111113;
  color: var(--accent-lime);
  font: 700 11.5px Consolas, monospace;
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
}
.telemetry-mini span {
  color: var(--text-muted);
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
  left: 16px;
  right: 16px;
  bottom: 16px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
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
  gap: 7px;
}
.gesture-hints {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0 0 6px 4px;
  pointer-events: none;
}
.gesture-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.mouse-hint-ico {
  width: 28px;
  height: 28px;
  display: block;
  flex: none;
  filter: drop-shadow(0 1.5px 2px rgba(0, 0, 0, 0.2));
}
.gesture-label {
  font-size: 13.5px;
  font-weight: 900;
  line-height: 1.1;
  letter-spacing: 0.6px;
  color: #ffffff;
  -webkit-text-stroke: 3.6px #0b0b0d;
  paint-order: stroke fill;
  text-shadow: 0 1.5px 3px rgba(0, 0, 0, 0.28);
}

/* Official ZZZ Bottom-Left Compact Dual Drop-Up Pills (Floor + View Mode) */
.bottom-left-pills {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dropup-anchor {
  position: relative;
}
.zzz-floor-trigger {
  min-width: 154px;
  height: 42px;
  padding: 0 15px 0 18px;
  border-radius: 999px;
  border: 3.5px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.032) 0 2px, transparent 2px 5px),
    #0e0f11;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  box-shadow:
    0 0 0 1.5px #09090b,
    0 6px 14px rgba(0, 0, 0, 0.34),
    inset 0 0 0 2.2px #070709;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}
.zzz-floor-trigger.view-trigger {
  min-width: 124px;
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
  gap: 9px;
  min-width: 0;
}
.trigger-name {
  font-size: 16px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.6px;
  color: #ffffff;
  white-space: nowrap;
}
.trigger-sub-badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: #d8df00;
  animation: zzz-accent-breathe 2.4s ease-in-out infinite;
  color: #0e0f11;
  font-size: 11px;
  font-weight: 900;
  font-style: normal;
  line-height: 1.2;
  white-space: nowrap;
}
.trigger-caret {
  width: 13px;
  height: 13px;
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
  bottom: 52px;
  width: 232px;
  padding: 8px;
  border-radius: 22px;
  background: #2f3033;
  border: 2.2px solid #0b0b0d;
  box-shadow:
    0 14px 32px rgba(14, 13, 11, 0.46),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 26;
}
.zzz-floor-dropup.view-dropup {
  width: 222px;
}
.floor-drop-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.floor-drop-item {
  width: 100%;
  height: 44px;
  padding: 0 15px;
  border-radius: 999px;
  border: 2px solid transparent;
  background: transparent;
  color: #f4f3ef;
  display: flex;
  align-items: center;
  gap: 10px;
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
  inset: -1px;
  z-index: -1;
  border-radius: inherit;
  border: 2px solid #0b0b0d;
  animation:
    zzz-accent-breathe 2.4s ease-in-out infinite,
    zzz-key-swell 1.35s cubic-bezier(0.32, 0, 0.22, 1) infinite;
  will-change: transform, background-color;
}
.floor-pin-diamond {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  flex: none;
}
.floor-pin-diamond svg {
  width: 26px;
  height: 26px;
  display: block;
}
.floor-drop-name {
  flex: 1;
  text-align: left;
  font-size: 16px;
  font-weight: 900;
  font-style: italic;
  letter-spacing: 0.6px;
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
  animation: zzz-accent-breathe 2.4s ease-in-out infinite;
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
  align-items: center;
  justify-content: center;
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
  gap: 14px;
}
.zoom-btn {
  width: 38px;
  height: 38px;
  padding: 0;
  border-radius: 50%;
  border: 3px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.032) 0 2px, transparent 2px 5px),
    #0d0e10;
  color: #f4f5f7;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow:
    0 0 0 1.8px #08080a,
    0 4px 10px rgba(0, 0, 0, 0.28),
    inset 0 0 0 2px #070709;
  transition: transform 0.12s ease, border-color 0.14s ease, color 0.14s ease;
}
.zoom-btn svg {
  width: 18px;
  height: 18px;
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
  width: 214px;
  height: 9px;
  border-radius: 999px;
  background: linear-gradient(180deg, #3c3e44 0%, #2a2c31 100%);
  border: 2px solid #08080a;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.22),
    inset 0 1px 2px rgba(0, 0, 0, 0.65);
  outline: none;
  cursor: pointer;
}
.zoom-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 38% 32%, #f0f2f7 0%, #adb1ba 38%, #676b74 78%, #474a52 100%);
  border: 2.2px solid #08080a;
  box-shadow:
    0 2px 7px rgba(0, 0, 0, 0.48),
    inset 0 0 0 2.2px rgba(255, 255, 255, 0.28);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.14s ease;
}
.zoom-range::-webkit-slider-thumb:hover {
  transform: scale(1.08);
  box-shadow:
    0 0 0 2px #d8df00,
    0 2px 8px rgba(0, 0, 0, 0.5);
}

.bottom-right-group {
  display: flex;
  align-items: center;
  gap: 14px;
}
.zzz-circle-btn,
.zzz-compass-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 3.5px solid #4c4e54;
  background:
    repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.028) 0 2px, transparent 2px 5px),
    #0e0f11;
  box-shadow:
    0 0 0 1.5px #09090b,
    0 5px 12px rgba(0, 0, 0, 0.34),
    inset 0 0 0 2px #070709;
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
  width: 20px;
  height: 20px;
}
.zzz-compass-btn svg {
  width: 36px;
  height: 36px;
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

/* === MOBILE RESPONSIVE ADAPTATION (390px+) === */
@media (max-width: 820px) {
  .zzz-topbar {
    top: 10px;
    left: 10px;
    right: 10px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .map-title {
    font-size: 18px;
  }
  .map-subtitle {
    font-size: 9px;
  }
  .zzz-top-actions {
    gap: 8px;
  }
  .zzz-pill {
    min-width: auto;
    height: 36px;
    padding: 0 12px 0 5px;
    font-size: 12px;
    gap: 6px;
  }
  .pill-badge {
    width: 22px;
    height: 22px;
  }
  .pill-badge svg {
    width: 12px;
    height: 12px;
  }
  .zzz-icon-pill {
    width: 36px;
    height: 36px;
  }

  .zzz-popover {
    top: 106px;
    left: 10px;
    right: 10px;
    width: auto;
    max-height: calc(100vh - 190px);
  }

  .zzz-detail-drawer {
    top: auto;
    left: 10px;
    right: 10px;
    bottom: 72px;
    width: auto;
    max-height: 46vh;
  }
  .zzz-card-shell {
    max-height: 46vh;
  }

  .zzz-bottom-hud {
    left: 10px;
    right: 10px;
    bottom: 10px;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .bottom-left-group {
    align-items: flex-start;
  }
  .zzz-floor-trigger {
    min-width: 126px;
    height: 36px;
    padding: 0 12px 0 14px;
  }
  .zzz-floor-trigger.view-trigger {
    min-width: 102px;
  }
  .trigger-name {
    font-size: 13.5px;
  }
  .zzz-floor-dropup {
    bottom: 44px;
    width: 212px;
  }
  .bottom-center-group {
    position: static;
    transform: none;
    width: 100%;
  }
  .zoom-range {
    width: 150px;
  }
  .zoom-btn {
    width: 32px;
    height: 32px;
  }
  .bottom-right-group {
    position: fixed;
    right: 10px;
    bottom: 120px;
    flex-direction: column;
    gap: 6px;
  }
  .zzz-circle-btn,
  .zzz-compass-btn {
    width: 38px;
    height: 38px;
  }
}
</style>
