import Phaser from 'phaser'
import characterFrontUrl from './assets/character-front.png?url'
import bush001Url from './assets/bush-001.png?url'
import tree001Url from './assets/tree-001.png?url'
import uteUrl from './assets/ute.png?url'
import emuUrl from './assets/emu.png?url'
import kangarooUrl from './assets/kangaroo.png?url'
import groundGrass001Url from './assets/ground-grass-001.svg?url'

// Bush PNG may ship with a flat sand square — key these RGBs to transparent.
// Tall trees use TREE_SPRITE_KEY only — never add it to BUSH_TEXTURE_KEYS (foliage/bark can chroma away).
const BUSH_TEXTURE_KEYS = ['bush_001']
/** World tree sprite (`tree-001.png`). Bushes use `bush_001` only — different asset and code paths. */
const TREE_SPRITE_KEY = 'tree_001'
/** Player’s ute (`ute.png`) — one static prop near spawn. */
const UTE_SPRITE_KEY = 'ute'

/** Ambient wildlife sprites */
const WILDLIFE_EMU_KEY = 'emu'
const WILDLIFE_KANGAROO_KEY = 'kangaroo'

/** Baked grass overlay on 50px world tiles (`ground-grass-001.svg`). */
const GROUND_GRASS_KEY = 'ground_grass_001'
/** Opaque sand+grass stamp for terrain bake (avoids WebGL/canvas transparency upload issues). */
const GROUND_GRASS_OPAQUE_KEY = 'ground_grass_opaque'

/** Excavation grid and baked grass overlay — same size everywhere. */
const DIG_WORLD_TILE = 50

/** World-space layers: keep below any Y-sorted actor (Math.floor(y) can reach ~8k). */
const DEPTH_TERRAIN = -20000
const DEPTH_HOLES = -19000
const DEPTH_DIG_PARTICLES = -18900
/** Above all world Y depths; revealed markers stay on top of actors. */
const DEPTH_REVEALED_FIND = 50000
/** Dev overlay: hidden-gold markers (below revealed find art). */
const DEPTH_DEBUG_HIDDEN_GOLD = 45000
/** Testing: +10,000% = 101× odds for heavy-vein rolls in rollNuggetWeightGrams when Gold rush is on (no pMed/pLeg/bonus caps). */
const GOLD_RUSH_WEIGHT_CHANCE_MUL = 101

const BUSH_ANCHOR_Y = 0.9

const BUSH_CHROMA_RGB = [
  [255, 222, 145], // #FFDE91
  [245, 212, 135], // #F5D487
  [252, 228, 156],
  [247, 227, 156],
  [255, 222, 160]
]

// Remove all default margins so the canvas can fill nicely.
document.body.style.margin = '0'
document.body.style.background = '#FFDE91' // ground (matches baked sand)

/** localStorage keys — world gen sliders + debug/testing toggles (extend debug JSON for new flags). */
const LS_WORLDGEN = 'prospector.worldGen.v1'
const LS_DEBUG = 'prospector.debug.v1'

class MainScene extends Phaser.Scene {
  init(data) {
    if (data && typeof data.worldSeed === 'string' && data.worldSeed.length > 0) {
      this.worldSeed = data.worldSeed
    } else {
      this.worldSeed = `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
    }

    const wg = data?.worldGen
    const fromRestart =
      wg &&
      typeof wg === 'object' &&
      Number.isFinite(Number(wg.goldAmount)) &&
      Number.isFinite(Number(wg.epicChanceMul)) &&
      Number.isFinite(Number(wg.legendaryChanceMul))

    if (fromRestart) {
      this.worldGen = {
        goldAmount: Phaser.Math.Clamp(Math.round(Number(wg.goldAmount)), 8, 50),
        epicChanceMul: Phaser.Math.Clamp(Number(wg.epicChanceMul), 0, 2),
        legendaryChanceMul: Phaser.Math.Clamp(Number(wg.legendaryChanceMul), 0, 2)
      }
    } else {
      const base = { goldAmount: 27, epicChanceMul: 1, legendaryChanceMul: 1 }
      const stored = this.readWorldGenFromStorage()
      this.worldGen = {
        goldAmount: stored?.goldAmount ?? base.goldAmount,
        epicChanceMul: stored?.epicChanceMul ?? base.epicChanceMul,
        legendaryChanceMul: stored?.legendaryChanceMul ?? base.legendaryChanceMul
      }
    }
  }

  readWorldGenFromStorage() {
    try {
      const raw = localStorage.getItem(LS_WORLDGEN)
      if (!raw) return null
      const o = JSON.parse(raw)
      if (!o || typeof o !== 'object') return null
      const out = {}
      if (Number.isFinite(Number(o.goldAmount))) {
        out.goldAmount = Phaser.Math.Clamp(Math.round(Number(o.goldAmount)), 8, 50)
      }
      if (Number.isFinite(Number(o.epicChanceMul))) {
        out.epicChanceMul = Phaser.Math.Clamp(Number(o.epicChanceMul), 0, 2)
      }
      if (Number.isFinite(Number(o.legendaryChanceMul))) {
        out.legendaryChanceMul = Phaser.Math.Clamp(Number(o.legendaryChanceMul), 0, 2)
      }
      return Object.keys(out).length ? out : null
    } catch {
      return null
    }
  }

  persistWorldGenFromDom() {
    try {
      const gg = document.getElementById('gen-gold')
      const ge = document.getElementById('gen-epic')
      const gl = document.getElementById('gen-legendary')
      if (!gg || !ge || !gl) return
      const payload = {
        goldAmount: Phaser.Math.Clamp(Math.round(Number(gg.value)), 8, 50),
        epicChanceMul: Phaser.Math.Clamp(Number(ge.value) / 100, 0, 2),
        legendaryChanceMul: Phaser.Math.Clamp(Number(gl.value) / 100, 0, 2)
      }
      localStorage.setItem(LS_WORLDGEN, JSON.stringify(payload))
    } catch {
      /* ignore quota / private mode */
    }
  }

  applyDebugFromStorage() {
    let o = {}
    try {
      const raw = localStorage.getItem(LS_DEBUG)
      if (raw) o = JSON.parse(raw) || {}
    } catch {
      o = {}
    }
    const sg = document.getElementById('hud-debug-show-gold')
    const gr = document.getElementById('hud-gold-rush')
    if (sg && typeof o.showGold === 'boolean') sg.checked = o.showGold
    if (gr && typeof o.goldRush === 'boolean') gr.checked = o.goldRush
  }

  persistDebugFromStorage() {
    try {
      let base = {}
      try {
        const raw = localStorage.getItem(LS_DEBUG)
        if (raw) base = JSON.parse(raw) || {}
      } catch {
        base = {}
      }
      if (!base || typeof base !== 'object') base = {}
      const sg = document.getElementById('hud-debug-show-gold')
      const gr = document.getElementById('hud-gold-rush')
      const o = {
        ...base,
        showGold: !!(sg && sg.checked),
        goldRush: !!(gr && gr.checked)
      }
      localStorage.setItem(LS_DEBUG, JSON.stringify(o))
    } catch {
      /* ignore */
    }
  }

  preload() {
    this.load.image('player_front', characterFrontUrl)
    this.load.image('bush_001', bush001Url)
    this.load.image(TREE_SPRITE_KEY, tree001Url)
    this.load.image(UTE_SPRITE_KEY, uteUrl)
    this.load.image(WILDLIFE_EMU_KEY, emuUrl)
    this.load.image(WILDLIFE_KANGAROO_KEY, kangarooUrl)
    this.load.image(GROUND_GRASS_KEY, groundGrass001Url)
  }

  stripFlatBackgroundFromPropTextures(keys, rgbKeys, rgbDistanceThreshold) {
    for (const key of keys) {
      if (!this.textures.exists(key)) continue
      const img = this.textures.get(key).getSourceImage()
      const iw = img.naturalWidth || img.width
      const ih = img.naturalHeight || img.height
      if (!iw || !ih) continue

      const canvas = document.createElement('canvas')
      canvas.width = iw
      canvas.height = ih
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0)
      const imageData = ctx.getImageData(0, 0, iw, ih)
      const d = imageData.data
      const thr = rgbDistanceThreshold

      for (let i = 0; i < d.length; i += 4) {
        const r = d[i]
        const g = d[i + 1]
        const b = d[i + 2]
        for (let k = 0; k < rgbKeys.length; k++) {
          const [kr, kg, kb] = rgbKeys[k]
          const dist = Math.hypot(r - kr, g - kg, b - kb)
          if (dist < thr) {
            d[i] = 0
            d[i + 1] = 0
            d[i + 2] = 0
            d[i + 3] = 0
            break
          }
        }
      }

      ctx.putImageData(imageData, 0, 0)
      this.textures.remove(key)
      this.textures.addCanvas(key, canvas)
    }
  }

  create() {
    this.stripFlatBackgroundFromPropTextures(BUSH_TEXTURE_KEYS, BUSH_CHROMA_RGB, 48)

    // Large world size (in pixels)
    const worldWidth = 9000
    const worldHeight = 7000

    // Physics + camera bounds match the world
    this.physics.world.setBounds(0, 0, worldWidth, worldHeight)
    this.cameras.main.setBounds(0, 0, worldWidth, worldHeight)

    // Bake terrain (sand only). Bushes/trees are separate sprites (Y-sorted with player).
    const props = this.generatePropsData(worldWidth, worldHeight)
    const spawnCx = worldWidth * 0.5
    const spawnCy = worldHeight * 0.5
    this.ensureNearPlayerTree(props, spawnCx, spawnCy, worldWidth, worldHeight)
    const grassKeys = props.grassTileKeys || new Set()
    const treesList = props.trees
    if (treesList?.length) {
      const t = treesList[treesList.length - 1]
      const ts = DIG_WORLD_TILE
      const nCellX = Math.floor(worldWidth / ts)
      const nCellY = Math.floor(worldHeight / ts)
      const nr = new Phaser.Math.RandomDataGenerator(['prospector-grass-near-start-tree', this.worldSeed])
      for (let j = 0; j < 22; j++) {
        if (nr.frac() > 0.65) continue
        const ox = nr.realInRange(-88, 88)
        const oy = nr.realInRange(-72, 72)
        const mtx = Math.floor((t.x + ox) / ts)
        const mty = Math.floor((t.y + oy) / ts)
        if (mtx >= 1 && mty >= 1 && mtx < nCellX - 1 && mty < nCellY - 1) grassKeys.add(`${mtx},${mty}`)
      }
    }
    this.buildBakedBackground(worldWidth, worldHeight, grassKeys)

    // Excavation (tile-based digging) — must exist before spawning targets (depth rolls use maxDepth).
    // Hold Space to deepen the current tile at holdDigIntervalMs (first tick on press is immediate).
    // Soil ends at maxDepth (100). Stratum hardClayDepth (101) is hard clay / bedrock: further digs do not deepen.
    this.dig = {
      tileSize: DIG_WORLD_TILE,
      maxDepth: 100,
      hardClayDepth: 101,
      holdDigIntervalMs: 232,
      // ~same max vertical signal as old 10×70 when maxDepth was 50
      depthScalePx: 14,
      depthByTile: new Map(), // key "tx,ty" -> depth int
      holes: new Map() // key "tx,ty" -> Image
    }
    this.createHoleTextures()
    this.createDigParticles()

    this.applyDebugFromStorage()
    const goldRushEl = document.getElementById('hud-gold-rush')
    this._goldRush = !!(goldRushEl && goldRushEl.checked)
    this._onGoldRushChange = () => this.persistDebugFromStorage()
    if (goldRushEl) goldRushEl.addEventListener('change', this._onGoldRushChange)

    // Hidden targets (gold + junk). Detector will lead to either.
    this.targets = this.spawnHiddenTargets(worldWidth, worldHeight, {
      gold: this.worldGen.goldAmount,
      junk: 24
    })
    this.foundGold = []
    this.foundJunk = []
    this.sessionFindsLog = []

    // Player sprite (compact hitbox under feet; movement unchanged)
    const dispW = 36
    const dispH = 44
    const spawnX = worldWidth * 0.5
    const spawnY = worldHeight * 0.5
    this.player = this.physics.add.image(spawnX, spawnY, 'player_front')
    this.player.setDisplaySize(dispW, dispH)
    this.player.setVisible(true)
    this.player.setAlpha(1)
    this.player.body.setSize(18, 12)
    this.player.body.setOffset((dispW - 18) / 2, dispH - 12 - 3)
    this.player.body.setCollideWorldBounds(true)

    this.playerUte = null
    if (this.textures.exists(UTE_SPRITE_KEY)) {
      const tex = this.textures.get(UTE_SPRITE_KEY)
      const fr = tex.get()
      const src = tex.getSourceImage()
      const iw = Math.max(1, src?.naturalWidth || src?.width || fr.width || 1)
      const uteTargetW = 142
      const scale = uteTargetW / iw
      const gap = 22
      const playerTop = spawnY - dispH * 0.5
      const uteBottomY = playerTop - gap
      const ux = spawnX
      this.playerUte = this.add.image(ux, uteBottomY, UTE_SPRITE_KEY).setOrigin(0.5, 1)
      this.playerUte.setScale(scale, scale)
    }

    this.detectorReadout = this.add
      .text(spawnX + dispW * 0.5 + 2, spawnY - dispH * 0.5 - 2, '0', {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: '10px',
        color: '#000000'
      })
      .setOrigin(0, 0)

    this.spawnFloraSprites(props)
    this.spawnAmbientWildlife(worldWidth, worldHeight)
    this.depthObjects = [
      this.player,
      this.detectorReadout,
      ...(this.playerUte ? [this.playerUte] : []),
      ...this.floraSprites,
      ...(this.wildlife || []).map((w) => w.sprite)
    ]

    // Brief movement lock after successful digs (game feel)
    this.movementPausedUntilMs = 0

    // WASD movement
    this.keys = this.input.keyboard.addKeys('W,A,S,D')
    this.digKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE)
    this._lastHoldDigAtMs = -Infinity
    this._digHoldNeedsClear = false

    // Smooth camera follow (zoom 1:1 — world pixels match screen pixels)
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12)
    this.cameras.main.setZoom(1)
    this.cameras.main.setRoundPixels(true)
    // Snap so the player is centered on the viewport immediately (lerp alone can lag first frames).
    this.cameras.main.centerOn(this.player.x, this.player.y)

    // HTML HUD overlay (above the canvas)
    // We use regular HTML for crisp text and keep Phaser text only for in-world popups.
    this.hud = {
      signal: document.getElementById('hud-signal'),
      goldLeft: document.getElementById('hud-gold-left'),
      leaderboard: document.getElementById('hud-leaderboard'),
      fps: document.getElementById('hud-fps'),
      bagBtn: document.getElementById('hud-bag')
    }

    // Nugget encounter overlay (Pokémon-inspired)
    this.encounter = {
      root: document.getElementById('encounter'),
      canvas: document.getElementById('encounter-canvas'),
      name: document.getElementById('encounter-name'),
      callout: document.getElementById('encounter-callout'),
      weight: document.getElementById('encounter-weight'),
      rarity: document.getElementById('encounter-rarity'),
      value: document.getElementById('encounter-value'),
      close: document.getElementById('encounter-close')
    }
    this.encounterOpen = false
    if (this.encounter.close) {
      this.encounter.close.addEventListener('click', () => this.closeEncounter())
    }
    // Click backdrop to continue (once allowed)
    if (this.encounter.root) {
      this.encounter.root.addEventListener('mousedown', (e) => {
        if (!this.encounterOpen) return
        if (!this.canDismissEncounter()) return
        const t = e.target
        if (t && t.classList && t.classList.contains('backdrop')) this.closeEncounter()
      })
    }

    // Bag / journal overlay
    this.bag = {
      root: document.getElementById('bag'),
      gold: document.getElementById('bag-gold'),
      junk: document.getElementById('bag-junk'),
      total: document.getElementById('bag-total'),
      close: document.getElementById('bag-close')
    }
    this.bagOpen = false
    if (this.hud.bagBtn) {
      this.hud.bagBtn.addEventListener('click', () => this.toggleBag())
    }
    if (this.bag.close) {
      this.bag.close.addEventListener('click', () => this.closeBag())
    }

    // Space on overlays: dismiss gold encounter when Continue is live; otherwise block default button activation.
    this._swallowSpaceOnOverlays = (e) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      const onEncounterRoot = this.encounter?.root && e.currentTarget === this.encounter.root
      if (onEncounterRoot && this.encounterOpen && this.canDismissEncounter()) {
        e.preventDefault()
        e.stopPropagation()
        this.closeEncounter()
        return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    if (this.encounter?.root) {
      this.encounter.root.addEventListener('keydown', this._swallowSpaceOnOverlays, true)
    }
    if (this.bag?.root) {
      this.bag.root.addEventListener('keydown', this._swallowSpaceOnOverlays, true)
    }
    this.events.once('shutdown', () => {
      if (this.encounter?.root) this.encounter.root.removeEventListener('keydown', this._swallowSpaceOnOverlays, true)
      if (this.bag?.root) this.bag.root.removeEventListener('keydown', this._swallowSpaceOnOverlays, true)
    })

    const seedBtn = document.getElementById('hud-seed')
    if (seedBtn) {
      this._onSeedClick = () => {
        if (this.encounterOpen) this.closeEncounter()
        if (this.bagOpen) this.closeBag()
        this.persistWorldGenFromDom()
        const elGold = document.getElementById('gen-gold')
        const elEpic = document.getElementById('gen-epic')
        const elLeg = document.getElementById('gen-legendary')
        const goldAmount = elGold
          ? Phaser.Math.Clamp(Math.round(Number(elGold.value)), 8, 50)
          : this.worldGen.goldAmount
        const epicChanceMul = elEpic
          ? Phaser.Math.Clamp(Number(elEpic.value) / 100, 0, 2)
          : this.worldGen.epicChanceMul
        const legendaryChanceMul = elLeg
          ? Phaser.Math.Clamp(Number(elLeg.value) / 100, 0, 2)
          : this.worldGen.legendaryChanceMul
        this.scene.restart({
          worldSeed: `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
          worldGen: { goldAmount, epicChanceMul, legendaryChanceMul }
        })
      }
      seedBtn.addEventListener('click', this._onSeedClick)
      this.events.once('shutdown', () => seedBtn.removeEventListener('click', this._onSeedClick))
    }

    this._worldGenInputCleanups = []
    const bindGenDisplay = (rangeId, valId, format) => {
      const rangeEl = document.getElementById(rangeId)
      const valEl = document.getElementById(valId)
      if (!rangeEl || !valEl) return
      const onInput = () => {
        valEl.textContent = format(rangeEl)
        this.persistWorldGenFromDom()
      }
      onInput()
      rangeEl.addEventListener('input', onInput)
      this._worldGenInputCleanups.push(() => rangeEl.removeEventListener('input', onInput))
    }
    bindGenDisplay('gen-gold', 'gen-gold-val', (el) => String(el.value))
    bindGenDisplay('gen-epic', 'gen-epic-val', (el) => `${el.value}%`)
    bindGenDisplay('gen-legendary', 'gen-legendary-val', (el) => `${el.value}%`)

    const syncSlidersFromWorldGen = () => {
      const g = this.worldGen
      const gg = document.getElementById('gen-gold')
      const ge = document.getElementById('gen-epic')
      const gl = document.getElementById('gen-legendary')
      if (gg) gg.value = String(g.goldAmount)
      if (ge) ge.value = String(Math.round(g.epicChanceMul * 100))
      if (gl) gl.value = String(Math.round(g.legendaryChanceMul * 100))
      ;[gg, ge, gl].forEach((el) => el?.dispatchEvent(new Event('input', { bubbles: true })))
    }
    syncSlidersFromWorldGen()
    const debugGoldCb = document.getElementById('hud-debug-show-gold')
    if (debugGoldCb) {
      this._onDebugGoldToggle = () => {
        this._showDebugGold = !!debugGoldCb.checked
        this.syncDebugGoldOverlay()
        this.persistDebugFromStorage()
      }
      debugGoldCb.addEventListener('change', this._onDebugGoldToggle)
      this._showDebugGold = !!debugGoldCb.checked
      if (this._showDebugGold) this.syncDebugGoldOverlay()
    }
    this.events.once('shutdown', () => {
      for (const fn of this._worldGenInputCleanups) fn()
      this._worldGenInputCleanups = []
      this.clearDebugGoldOverlay()
      const cb = document.getElementById('hud-debug-show-gold')
      if (cb && this._onDebugGoldToggle) cb.removeEventListener('change', this._onDebugGoldToggle)
      const grEl = document.getElementById('hud-gold-rush')
      if (grEl && this._onGoldRushChange) grEl.removeEventListener('change', this._onGoldRushChange)
    })

    // Simple procedural beep (no external audio files)
    this.nextBeepAtMs = 0
    this.lastBeepAtMs = -Infinity
    this.detectorBeepSuppressed = false
    this.audioCtx = null
    this.audioEnabled = false
    this.armAudioOnFirstGesture()

    // Detector calculations can be expensive; cache and refresh (faster when hot).
    this.cachedNearest = Infinity
    this.cachedEffectiveDist = Infinity
    this.cachedDetector = 0
    this.cachedSignal = 'No signal'
    this.cachedCloseness = 0
    this.cachedBuriedMass = 0
    this.cachedDepthRemaining = 0
    this.cachedSameTileAsNearest = false
    this.cachedDetectorLocked = false
    this.detectorBeepPhase = 0
    this.nextDetectorUpdateAtMs = 0

    // FPS counter update timing (HTML)
    this.nextFpsUpdateAtMs = 0

    // Initialize HUD once
    this.hudSet('signal', 'Signal weak')
    this.hudSet('leaderboard', 'Top Nuggets\n—')
    this.hudSet('fps', 'FPS: --')
    this.refreshGoldLeftHud()
    this.refreshFindsHud()

    // Cache keys (avoid creating them in update)
    this.keyB = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.B)
    this.keyEsc = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    this.keyEnter = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER)

    // Next frame: layout + scale can settle (avoids wrong camera on first paint).
    this.time.delayedCall(0, () => {
      this.scale.refresh()
      if (this.player && this.cameras?.main) {
        this.cameras.main.centerOn(this.player.x, this.player.y)
      }
    })
  }

  tileKey(tx, ty) {
    return `${tx},${ty}`
  }

  getTileAt(x, y) {
    const ts = this.dig.tileSize
    return { tx: Math.floor(x / ts), ty: Math.floor(y / ts) }
  }

  getDepthAtTile(tx, ty) {
    return this.dig.depthByTile.get(this.tileKey(tx, ty)) || 0
  }

  setDepthAtTile(tx, ty, depth) {
    const key = this.tileKey(tx, ty)
    this.dig.depthByTile.set(key, depth)

    // Visual hole (single sprite per tile, swapping textures as depth increases)
    const ts = this.dig.tileSize
    const cx = tx * ts + ts / 2
    const cy = ty * ts + ts / 2
    const texKey = `hole_${Math.min(depth, this.dig.maxDepth)}`

    let hole = this.dig.holes.get(key)
    if (!hole) {
      hole = this.add.image(cx, cy, texKey)
      this.dig.holes.set(key, hole)
    } else {
      hole.setTexture(texKey)
    }
    hole.setDepth(DEPTH_HOLES)
  }

  createHoleTextures() {
    // Crater sprites sized to excavation tile (50px); symmetric pit read.
    const max = this.dig.maxDepth
    for (let d = 1; d <= max; d++) {
      const hk = `hole_${d}`
      if (this.textures.exists(hk)) this.textures.remove(hk)
    }
    for (let d = 1; d <= max; d++) {
      const size = this.dig.tileSize
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')

      const cx = size / 2
      const cy = size / 2
      const depthVis = 13 + 11.8 * (1 - Math.exp(-d / 8.6))
      const r = Math.min(22, depthVis)
      const inner = r * 0.58
      const tilt = 0.08

      ctx.globalAlpha = 1
      const rimGrad = ctx.createRadialGradient(cx, cy - 3, inner * 0.1, cx, cy, r * 1.05)
      rimGrad.addColorStop(0, 'rgba(255, 236, 200, 0.32)')
      rimGrad.addColorStop(0.52, 'rgba(190, 170, 130, 0.16)')
      rimGrad.addColorStop(1, 'rgba(95, 84, 62, 0.24)')
      ctx.fillStyle = rimGrad
      ctx.beginPath()
      ctx.ellipse(cx, cy, r * 1.04, r * 0.9, tilt, 0, Math.PI * 2)
      ctx.fill()

      const darkness = Math.min(0.78, 0.16 + d * 0.0125)
      const bedGrad = ctx.createRadialGradient(cx, cy - 2, inner * 0.06, cx, cy, inner * 1.1)
      bedGrad.addColorStop(0, `rgba(48, 46, 38, ${darkness * 0.48})`)
      bedGrad.addColorStop(0.58, `rgba(18, 20, 16, ${darkness})`)
      bedGrad.addColorStop(1, `rgba(10, 11, 9, ${Math.min(0.9, darkness + 0.1)})`)
      ctx.fillStyle = bedGrad
      ctx.beginPath()
      ctx.ellipse(cx, cy + 0.5, inner * 1.1, inner * 0.86, tilt, 0, Math.PI * 2)
      ctx.fill()

      ctx.globalAlpha = Math.min(0.85, 0.32 + d * 0.0085)
      ctx.fillStyle = '#4a4336'
      ctx.beginPath()
      ctx.ellipse(cx, cy + 2, inner * 0.52, inner * 0.32, tilt, 0, Math.PI * 2)
      ctx.fill()

      ctx.globalAlpha = Math.min(0.62, 0.11 + d * 0.007)
      ctx.fillStyle = '#c4b090'
      ctx.beginPath()
      ctx.ellipse(cx - 3, cy - 4, inner * 0.38, inner * 0.2, tilt, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1

      const key = `hole_${d}`
      this.textures.addCanvas(key, canvas)
    }
  }

  /** RGB tint for dig debris: light sand at shallow depth → dark earth at max depth. */
  digParticleTintForDepth(depthLayers) {
    const max = Math.max(1, this.dig.maxDepth)
    const u = Phaser.Math.Clamp(depthLayers / max, 0, 1)
    const r1 = 0xe9
    const g1 = 0xca
    const b1 = 0x80
    const r2 = 0x42
    const g2 = 0x36
    const b2 = 0x22
    const r = Math.round(r1 + (r2 - r1) * u)
    const g = Math.round(g1 + (g2 - g1) * u)
    const b = Math.round(b1 + (b2 - b1) * u)
    return (r << 16) | (g << 8) | b
  }

  createDigParticles() {
    // One-shot dig chips: 10×10 warm squares, slow fade (texture rebuilt each scene).
    if (this.textures.exists('dirt')) this.textures.remove('dirt')
    const g = this.add.graphics()
    g.fillStyle(0xe9ca80, 1)
    g.fillRect(0, 0, 10, 10)
    g.generateTexture('dirt', 10, 10)
    g.destroy()

    this._digParticleTint = 0xffffff
    this.dirtParticles = this.add.particles(0, 0, 'dirt', {
      speed: { min: 18, max: 52 },
      angle: { min: 200, max: 340 },
      lifespan: { min: 1400, max: 2600 },
      quantity: 0,
      scale: { start: 1, end: 0.92 },
      alpha: { start: 0.92, end: 0 }
    })
    this.dirtParticles.emitCallbackScope = this
    this.dirtParticles.emitCallback = function (particle) {
      particle.tint = this._digParticleTint
    }
    this.dirtParticles.setDepth(DEPTH_DIG_PARTICLES)
  }

  hudSet(key, value) {
    const el = this.hud?.[key]
    if (el) el.textContent = value
  }

  /** Hard clay / bedrock: dense low thud + short metallic clink (procedural). */
  hardClayStrikeSound() {
    if (!this.audioEnabled || !this.audioCtx) return
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {})
    }
    if (this.audioCtx.state === 'suspended') return

    const t0 = this.audioCtx.currentTime
    const tEnd = t0 + 0.11

    // Dense body (two detuned sines = dead “clay” thunk)
    const body1 = this.audioCtx.createOscillator()
    body1.type = 'sine'
    body1.frequency.setValueAtTime(58, t0)
    body1.frequency.exponentialRampToValueAtTime(38, t0 + 0.072)

    const body2 = this.audioCtx.createOscillator()
    body2.type = 'triangle'
    body2.frequency.setValueAtTime(74, t0)
    body2.frequency.exponentialRampToValueAtTime(44, t0 + 0.055)

    const bodyGain = this.audioCtx.createGain()
    bodyGain.gain.setValueAtTime(0.0001, t0)
    bodyGain.gain.exponentialRampToValueAtTime(0.072, t0 + 0.004)
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, tEnd)

    body1.connect(bodyGain)
    body2.connect(bodyGain)
    bodyGain.connect(this.audioCtx.destination)
    body1.start(t0)
    body1.stop(tEnd)
    body2.start(t0)
    body2.stop(tEnd - 0.012)

    // Short “tool ring” — narrow noise burst
    const nbuf = this.audioCtx.createBuffer(1, Math.floor(this.audioCtx.sampleRate * 0.045), this.audioCtx.sampleRate)
    const nd = nbuf.getChannelData(0)
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.55
    const ns = this.audioCtx.createBufferSource()
    ns.buffer = nbuf
    const nf = this.audioCtx.createBiquadFilter()
    nf.type = 'bandpass'
    nf.frequency.value = 920
    nf.Q.value = 4.2
    const ng = this.audioCtx.createGain()
    ng.gain.setValueAtTime(0.0001, t0)
    ng.gain.exponentialRampToValueAtTime(0.028, t0 + 0.002)
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.038)
    ns.connect(nf)
    nf.connect(ng)
    ng.connect(this.audioCtx.destination)
    ns.start(t0)
    ns.stop(t0 + 0.042)

    // Tiny square ping for “iron on stone” edge (lowpassed — short, not piercing)
    const ping = this.audioCtx.createOscillator()
    ping.type = 'square'
    ping.frequency.setValueAtTime(210, t0)
    const pf = this.audioCtx.createBiquadFilter()
    pf.type = 'lowpass'
    pf.frequency.value = 1400
    pf.Q.value = 0.7
    const pg = this.audioCtx.createGain()
    pg.gain.setValueAtTime(0.0001, t0)
    pg.gain.exponentialRampToValueAtTime(0.01, t0 + 0.001)
    pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.022)
    ping.connect(pf)
    pf.connect(pg)
    pg.connect(this.audioCtx.destination)
    ping.start(t0)
    ping.stop(t0 + 0.024)
  }

  /** At max soil depth: no deeper cut, final feedback only. */
  handleHardClayStrike() {
    this.hardClayStrikeSound()
    this.cameras.main.shake(85, 0.0042)
    this.movementPausedUntilMs = Math.max(this.movementPausedUntilMs, this.time.now + 100)
    this.nextDetectorUpdateAtMs = 0
    this.nextBeepAtMs = Math.max(this.nextBeepAtMs, this.time.now + 380)
  }

  refreshGoldLeftHud() {
    let sum = 0
    if (this.targets) {
      for (const t of this.targets) {
        if (t.type === 'gold' && !t.revealed) sum += t.weightGrams || 0
      }
    }
    const label = sum <= 0 ? '0g' : this.formatGrams(sum)
    this.hudSet('goldLeft', label)
    this.refreshMapContentsSummary()
  }

  /** Bottom strip: session take + last few finds (DOM only on dig, not per frame). */
  refreshFindsHud() {
    const totalEl = document.getElementById('hud-finds-total')
    const rowEl = document.getElementById('hud-finds-items')
    if (!totalEl || !rowEl) return

    let total = 0
    for (const g of this.foundGold || []) total += Number(g.value) || 0
    for (const j of this.foundJunk || []) total += Number(j.value) || 0
    totalEl.textContent = this.formatMoneyUsd(total)

    const log = this.sessionFindsLog || []
    const recent = log.slice(-8)
    if (!recent.length) {
      rowEl.innerHTML = '<span class="finds-empty">No finds yet</span>'
      return
    }

    const parts = []
    for (const f of recent) {
      const src = f.iconDataUrl || ''
      const grams = this.escapeHtml(this.formatGrams(f.weightGrams || 0))
      const val = this.escapeHtml(this.formatMoneyUsd(f.value || 0))
      const title = this.escapeHtml((f.displayName || '').slice(0, 120))
      const img = src ? `<img alt="" src="${src}">` : '<div class="find-icon-ph" aria-hidden="true"></div>'
      parts.push(
        `<div class="find-chip" title="${title}">${img}<div class="find-meta"><span class="find-w">${grams}</span><span class="find-v">${val}</span></div></div>`
      )
    }
    rowEl.innerHTML = parts.join('')
  }

  /** Buried targets only (no positions); updates with digs and new seeds. */
  refreshMapContentsSummary() {
    const el = document.getElementById('hud-map-summary')
    if (!el || !this.targets) return

    const goldOrder = ['Legendary', 'Epic', 'Rare', 'Uncommon', 'Common']
    const goldBy = Object.fromEntries(goldOrder.map((k) => [k, 0]))
    let junk = 0

    for (const t of this.targets) {
      if (t.revealed) continue
      if (t.type === 'junk') junk++
      else if (t.type === 'gold') {
        const name = t.rarity?.name || 'Common'
        if (goldBy[name] !== undefined) goldBy[name]++
        else goldBy.Common++
      }
    }

    const rows = []
    for (const tier of goldOrder) {
      const n = goldBy[tier]
      if (n > 0) rows.push({ n, label: `${tier} gold` })
    }
    if (junk > 0) rows.push({ n: junk, label: 'Junk' })

    if (rows.length === 0) {
      el.innerHTML = '<div class="map-summary-empty">Nothing left buried</div>'
      return
    }

    el.innerHTML = rows
      .map(
        ({ n, label }) =>
          `<div class="map-summary-row"><span class="mul">${n}×</span><span>${this.escapeHtml(label)}</span></div>`
      )
      .join('')
  }

  toggleBag() {
    if (this.bagOpen) this.closeBag()
    else this.openBag()
  }

  openBag() {
    if (!this.bag?.root) return
    this.bagOpen = true
    this.movementPausedUntilMs = Number.POSITIVE_INFINITY
    this.renderBag()
    this.bag.root.setAttribute('aria-hidden', 'false')
  }

  closeBag() {
    if (!this.bag?.root) return
    if (!this.bagOpen) return
    this.bagOpen = false
    this.bag.root.setAttribute('aria-hidden', 'true')
    this.movementPausedUntilMs = this.time.now + 120
    this._digHoldNeedsClear = !!this.digKey?.isDown
  }

  renderBag() {
    if (!this.bag) return

    // Gold: biggest first
    const gold = [...this.foundGold].sort((a, b) => b.weightGrams - a.weightGrams)
    const junk = [...this.foundJunk]

    const totalGoldValue = gold.reduce((sum, g) => sum + (g.value || 0), 0)
    if (this.bag.total) this.bag.total.textContent = this.formatMoneyUsd(totalGoldValue)

    const rowHtml = (item) => {
      const icon = item.iconDataUrl ? `<img src="${item.iconDataUrl}" alt="" />` : ''
      const safeName = this.escapeHtml(item.displayName || item.name || 'Find')
      const safeRarity = this.escapeHtml(item.rarity?.name || 'Common')
      const safeWeight = this.escapeHtml(this.formatGrams(item.weightGrams || 0))
      const safeValue = this.escapeHtml(this.formatMoneyUsd(item.value || 0))
      return `
        <div class="row">
          <div class="icon">${icon}</div>
          <div>
            <div class="name">${safeName}</div>
            <div class="sub">
              <span>${safeRarity}</span>
              <span>${safeWeight}</span>
              <span>${safeValue}</span>
            </div>
          </div>
        </div>
      `
    }

    if (this.bag.gold) {
      this.bag.gold.innerHTML = gold.length ? gold.map(rowHtml).join('') : `<div class="row"><div class="icon"></div><div><div class="name">No gold yet</div><div class="sub">Dig tile by tile.</div></div></div>`
    }
    if (this.bag.junk) {
      this.bag.junk.innerHTML = junk.length ? junk.map(rowHtml).join('') : `<div class="row"><div class="icon"></div><div><div class="name">No junk yet</div><div class="sub">That’s… probably good.</div></div></div>`
    }
  }

  escapeHtml(s) {
    return String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;')
  }

  /**
   * Dollar display: full amount under 1K; compact K/M with one decimal (floored) from 1K up.
   * e.g. 1400 → $1.4K, 17511 → $17.5K, 1566444 → $1.5M
   */
  formatMoneyUsd(amount) {
    const n = Math.max(0, Number(amount) || 0)
    if (n >= 1_000_000_000) {
      const x = Math.floor((n / 1_000_000_000) * 10) / 10
      return `$${x.toFixed(1)}B`
    }
    if (n >= 1_000_000) {
      const x = Math.floor((n / 1_000_000) * 10) / 10
      return `$${x.toFixed(1)}M`
    }
    if (n >= 1000) {
      const x = Math.floor((n / 1000) * 10) / 10
      return `$${x.toFixed(1)}K`
    }
    const rounded = Math.round(n * 100) / 100
    if (Number.isInteger(rounded)) return `$${rounded}`
    return `$${rounded.toFixed(2)}`
  }

  /** Extra copy + styling for exceptionally heavy gold (rarity labels unchanged). */
  goldMassCallout(found) {
    if (found.type !== 'gold') return null
    const w = found.weightGrams || 0
    if (w >= 340) {
      return {
        cls: 'mass-mythic',
        line: 'A find for the ages',
        sub: 'The ground yields a mass that silences argument.',
        delay: 2600
      }
    }
    if (w >= 155) {
      return {
        cls: 'mass-colossal',
        line: 'Bedrock-scale pay',
        sub: 'Your detector earned a story worth retelling.',
        delay: 1700
      }
    }
    if (w >= 78) {
      return {
        cls: 'mass-grand',
        line: 'Remarkable strike',
        sub: 'Rare weight — the creek will talk about this one.',
        delay: 950
      }
    }
    return null
  }

  openEncounter(found, nuggetName) {
    if (!this.encounter?.root) return

    this.encounterOpen = true
    this.movementPausedUntilMs = Number.POSITIVE_INFINITY
    this.playDiscoverySound(found)

    // Delay before Continue is enabled: gold always 500ms (junk keeps rarity-based linger).
    const rarity = found.rarity?.name || 'Common'
    let delayMs
    if (found.type === 'gold') {
      delayMs = 500
    } else {
      delayMs =
        rarity === 'Legendary'
          ? 1700
          : rarity === 'Epic'
            ? 1400
            : rarity === 'Rare'
              ? 1200
              : 800
    }

    const root = this.encounter.root
    root.classList.remove('rare', 'legendary', 'historic', 'mass-grand', 'mass-colossal', 'mass-mythic')

    const mass = this.goldMassCallout(found)
    this.encounterCanDismissAtMs = this.time.now + delayMs
    if (this.encounter.close) this.encounter.close.disabled = true

    // Populate fields
    if (this.encounter.name) this.encounter.name.textContent = nuggetName
    if (this.encounter.weight) this.encounter.weight.textContent = this.formatGrams(found.weightGrams)
    if (this.encounter.rarity) this.encounter.rarity.textContent = found.rarity.name
    if (this.encounter.value) this.encounter.value.textContent = this.formatMoneyUsd(found.value)

    const co = this.encounter.callout
    if (co) {
      co.innerHTML = ''
      if (mass) {
        const line = document.createElement('div')
        line.className = 'callout-line'
        line.textContent = mass.line
        const sub = document.createElement('div')
        sub.className = 'callout-sub'
        sub.textContent = mass.sub
        co.append(line, sub)
        co.hidden = false
        root.classList.add(mass.cls)
      } else {
        co.hidden = true
      }
    }

    // Rare drama class
    if (found.rarity.name === 'Rare' || found.rarity.name === 'Epic') root.classList.add('rare')
    if (found.rarity.name === 'Legendary') root.classList.add('legendary')

    // Generate art (gold blob vs junk icon)
    if (found.type === 'junk') this.renderJunkArt(this.encounter.canvas, found)
    else this.renderNuggetArt(this.encounter.canvas, found)

    root.setAttribute('aria-hidden', 'false')
  }

  canDismissEncounter() {
    return this.time.now >= (this.encounterCanDismissAtMs || 0)
  }

  makeGoldIconDataUrl(found) {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    this.renderNuggetArt(c, found)
    return c.toDataURL('image/png')
  }

  makeJunkIconDataUrl(found) {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    this.renderJunkArt(c, found)
    return c.toDataURL('image/png')
  }

  renderJunkArt(canvas, found) {
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const seed = `${found.x.toFixed(2)}:${found.y.toFixed(2)}:${found.junk?.id || 'junk'}`
    const rng = new Phaser.Math.RandomDataGenerator([seed])

    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)

    // muted metal palette
    const metal = '#8a8476'
    const dark = 'rgba(0,0,0,0.45)'
    const highlight = 'rgba(255,255,255,0.25)'

    const cx = w / 2
    const cy = h / 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    // soft backdrop
    const grad = ctx.createRadialGradient(cx * 0.8, cy * 0.7, w * 0.05, cx, cy, w * 0.65)
    grad.addColorStop(0, 'rgba(155,148,127,0.10)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    const id = found.junk?.id
    ctx.strokeStyle = metal
    ctx.lineWidth = Math.max(2, w * 0.06)
    ctx.globalAlpha = 0.95

    if (id === 'horseshoe') {
      // U shape
      ctx.beginPath()
      ctx.arc(cx, cy + 2, w * 0.22, Math.PI * 0.15, Math.PI * 0.85, true)
      ctx.stroke()
      ctx.globalAlpha = 0.55
      ctx.strokeStyle = dark
      ctx.lineWidth = Math.max(2, w * 0.03)
      ctx.beginPath()
      ctx.arc(cx + 2, cy + 4, w * 0.18, Math.PI * 0.18, Math.PI * 0.82, true)
      ctx.stroke()
    } else if (id === 'casing') {
      // bullet casing (rounded rect)
      const rw = w * 0.34
      const rh = h * 0.46
      ctx.fillStyle = '#7f6a3a'
      ctx.globalAlpha = 0.9
      this.roundRectCanvas(ctx, cx - rw / 2, cy - rh / 2, rw, rh, w * 0.08)
      ctx.fill()
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = dark
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = highlight
      ctx.beginPath()
      ctx.moveTo(cx - rw * 0.25, cy - rh * 0.10)
      ctx.lineTo(cx - rw * 0.25, cy + rh * 0.20)
      ctx.stroke()
    } else if (id === 'nail') {
      // bent nail
      ctx.strokeStyle = metal
      ctx.globalAlpha = 0.92
      ctx.lineWidth = Math.max(3, w * 0.05)
      ctx.beginPath()
      ctx.moveTo(cx - w * 0.12, cy - h * 0.10)
      ctx.lineTo(cx + w * 0.10, cy + h * 0.16)
      ctx.lineTo(cx + w * 0.14, cy + h * 0.06)
      ctx.stroke()
    } else if (id === 'tin') {
      // tin scrap
      ctx.fillStyle = '#7a7f73'
      ctx.globalAlpha = 0.85
      ctx.beginPath()
      ctx.moveTo(cx - w * 0.22, cy - h * 0.10)
      ctx.lineTo(cx + w * 0.20, cy - h * 0.18)
      ctx.lineTo(cx + w * 0.18, cy + h * 0.18)
      ctx.lineTo(cx - w * 0.24, cy + h * 0.10)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 0.45
      ctx.strokeStyle = dark
      ctx.lineWidth = 2
      ctx.stroke()
    } else if (id === 'watch') {
      // broken watch
      ctx.globalAlpha = 0.9
      ctx.fillStyle = '#6c6f66'
      ctx.beginPath()
      ctx.arc(cx, cy, w * 0.20, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.35
      ctx.strokeStyle = highlight
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx - 2, cy - 2, w * 0.16, 0, Math.PI * 2)
      ctx.stroke()
      // cracked hand
      ctx.globalAlpha = 0.55
      ctx.strokeStyle = dark
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + w * 0.10, cy - h * 0.06)
      ctx.stroke()
    } else if (id === 'cap') {
      // bottle cap (simple gear-ish)
      const r = w * 0.20
      ctx.globalAlpha = 0.9
      ctx.fillStyle = '#7a6f5a'
      ctx.beginPath()
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2
        const rr = r * (i % 2 === 0 ? 1.0 : 0.82)
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
      }
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 0.35
      ctx.strokeStyle = dark
      ctx.lineWidth = 2
      ctx.stroke()
    } else {
      // fallback fun blob
      ctx.fillStyle = '#7a7f73'
      ctx.globalAlpha = 0.75
      ctx.beginPath()
      ctx.arc(cx, cy, w * 0.18, 0, Math.PI * 2)
      ctx.fill()
    }

    // tiny doodle sparkle for funny items
    if (found.junk?.funny && rng.frac() < 0.6) {
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = highlight
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cx + w * 0.18, cy - h * 0.16)
      ctx.lineTo(cx + w * 0.24, cy - h * 0.10)
      ctx.lineTo(cx + w * 0.18, cy - h * 0.04)
      ctx.stroke()
    }

    ctx.globalAlpha = 1
  }

  roundRectCanvas(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2))
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + h, rr)
    ctx.arcTo(x + w, y + h, x, y + h, rr)
    ctx.arcTo(x, y + h, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
  }

  closeEncounter() {
    if (!this.encounter?.root) return
    if (!this.encounterOpen) return
    if (!this.canDismissEncounter()) return

    this.encounterOpen = false
    this.encounter.root.setAttribute('aria-hidden', 'true')
    this.encounter.root.classList.remove('rare', 'legendary', 'historic', 'mass-grand', 'mass-colossal', 'mass-mythic')
    if (this.encounter.callout) {
      this.encounter.callout.innerHTML = ''
      this.encounter.callout.hidden = true
    }
    this.movementPausedUntilMs = this.time.now + 120
    this.releaseDetectorBeeps()
    this._digHoldNeedsClear = !!this.digKey?.isDown
  }

  renderNuggetArt(canvas, found) {
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const seed = `${found.x.toFixed(2)}:${found.y.toFixed(2)}:${found.weightGrams.toFixed(3)}`
    const rng = new Phaser.Math.RandomDataGenerator([seed])

    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)

    // Soft vignette behind the nugget
    const grad = ctx.createRadialGradient(w * 0.35, h * 0.30, w * 0.05, w * 0.5, h * 0.55, w * 0.6)
    grad.addColorStop(0, 'rgba(202,163,58,0.10)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // Nugget blob made from a jittered polygon
    const cx = w / 2
    const cy = h / 2
    const baseR = 34 + Math.min(52, Math.sqrt(found.weightGrams) * 4)
    const spikes = 14

    const points = []
    for (let i = 0; i < spikes; i++) {
      const ang = (i / spikes) * Math.PI * 2
      const jitter = rng.realInRange(-0.25, 0.25)
      const r = baseR * (1 + jitter) * rng.realInRange(0.88, 1.08)
      points.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r })
    }

    // Fill
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y)
    ctx.closePath()

    const gold = found.rarity.name === 'Legendary' ? '#ffe08a' : found.rarity.name === 'Epic' ? '#ffd26a' : '#caa33a'
    ctx.fillStyle = gold
    ctx.globalAlpha = 0.95
    ctx.fill()

    // Edge + facets
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.globalAlpha = 0.25
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.lineWidth = 1
    for (let i = 0; i < 6; i++) {
      ctx.beginPath()
      ctx.moveTo(cx + rng.realInRange(-20, 20), cy + rng.realInRange(-20, 20))
      ctx.lineTo(cx + rng.realInRange(-20, 20), cy + rng.realInRange(-20, 20))
      ctx.stroke()
    }

    ctx.globalAlpha = 1
  }

  armAudioOnFirstGesture() {
    const enable = () => {
      if (this.audioEnabled) return
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      this.audioCtx = new Ctx()
      this.audioEnabled = true

      // Subtle ambient bed (no external files).
      // Kept very quiet to avoid fatigue.
      this.startAmbientAudio()
    }

    // Browsers require a user gesture before audio can play.
    this.input.once('pointerdown', enable)
    if (this.input.keyboard) {
      this.input.keyboard.once('keydown', enable)
    }
  }

  startAmbientAudio() {
    if (!this.audioCtx || this.ambientStarted) return
    this.ambientStarted = true

    // Master ambient gain (very low)
    const master = this.audioCtx.createGain()
    master.gain.value = 0.018
    master.connect(this.audioCtx.destination)
    this.ambientMaster = master

    // Low "ground hum" (two detuned sines)
    const hum1 = this.audioCtx.createOscillator()
    const hum2 = this.audioCtx.createOscillator()
    hum1.type = 'sine'
    hum2.type = 'sine'
    hum1.frequency.value = 44
    hum2.frequency.value = 55

    const humGain = this.audioCtx.createGain()
    humGain.gain.value = 0.55
    hum1.connect(humGain)
    hum2.connect(humGain)
    humGain.connect(master)
    hum1.start()
    hum2.start()

    // Soft wind/noise using a looping noise buffer + lowpass filter
    const noiseBuffer = this.audioCtx.createBuffer(1, this.audioCtx.sampleRate * 2, this.audioCtx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.25

    const noise = this.audioCtx.createBufferSource()
    noise.buffer = noiseBuffer
    noise.loop = true

    const windFilter = this.audioCtx.createBiquadFilter()
    windFilter.type = 'lowpass'
    windFilter.frequency.value = 420

    const windGain = this.audioCtx.createGain()
    windGain.gain.value = 0.35

    noise.connect(windFilter)
    windFilter.connect(windGain)
    windGain.connect(master)
    noise.start()

    // Slow drift of wind filter frequency (simple LFO)
    const lfo = this.audioCtx.createOscillator()
    lfo.type = 'sine'
    lfo.frequency.value = 0.03
    const lfoGain = this.audioCtx.createGain()
    lfoGain.gain.value = 120
    lfo.connect(lfoGain)
    lfoGain.connect(windFilter.frequency)
    lfo.start()

    this.ambientNodes = { hum1, hum2, humGain, noise, windFilter, windGain, lfo, lfoGain }
  }

  beep(frequencyHz, durationMs = 55) {
    if (!this.audioEnabled || !this.audioCtx) return
    if (this.detectorBeepSuppressed) return

    // If the context is suspended, try to resume on next beep.
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {})
      return
    }

    const t0 = this.audioCtx.currentTime
    const t1 = t0 + durationMs / 1000

    const osc = this.audioCtx.createOscillator()
    const gain = this.audioCtx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(frequencyHz, t0)

    // Quick click-free envelope
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t1)

    osc.connect(gain)
    gain.connect(this.audioCtx.destination)

    osc.start(t0)
    osc.stop(t1)
  }

  suppressDetectorBeeps() {
    this.detectorBeepSuppressed = true
    this.nextBeepAtMs = Number.POSITIVE_INFINITY
  }

  releaseDetectorBeeps() {
    this.detectorBeepSuppressed = false
    this.nextBeepAtMs = 0
  }

  playDiscoverySound(found) {
    if (!this.audioEnabled || !this.audioCtx) return
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {})
    }
    if (this.audioCtx.state === 'suspended') return

    if (found.type === 'junk') {
      this._playDiscoveryJunk()
      return
    }
    const name = found.rarity?.name || 'Common'
    if (name === 'Legendary') this._playDiscoveryLegendary()
    else if (name === 'Epic' || name === 'Rare') this._playDiscoveryRare()
    else this._playDiscoveryCommon()
  }

  _discoveryMasterGain(peak = 0.14) {
    const g = this.audioCtx.createGain()
    g.gain.value = peak
    g.connect(this.audioCtx.destination)
    return g
  }

  /** Warm two-tone “strike” — Common / Uncommon gold. */
  _playDiscoveryCommon() {
    const t0 = this.audioCtx.currentTime
    const master = this._discoveryMasterGain(0.11)
    const lp = this.audioCtx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 2400
    lp.Q.value = 0.7
    lp.connect(master)

    const tone = (freq, delay, dur, type = 'triangle') => {
      const o = this.audioCtx.createOscillator()
      o.type = type
      const g = this.audioCtx.createGain()
      const t = t0 + delay
      o.frequency.setValueAtTime(freq, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.055, t + 0.014)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      o.connect(g)
      g.connect(lp)
      o.start(t)
      o.stop(t + dur + 0.02)
    }
    tone(349.23, 0, 0.09) // F4
    tone(523.25, 0.08, 0.12) // C5
  }

  /** Brighter rising motif — Rare / Epic gold. */
  _playDiscoveryRare() {
    const t0 = this.audioCtx.currentTime
    const master = this._discoveryMasterGain(0.13)
    const lp = this.audioCtx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(900, t0)
    lp.frequency.exponentialRampToValueAtTime(5200, t0 + 0.22)
    lp.Q.value = 0.6
    lp.connect(master)

    const freqs = [392, 493.88, 587.33, 698.46]
    freqs.forEach((f, i) => {
      const o = this.audioCtx.createOscillator()
      o.type = 'sine'
      const g = this.audioCtx.createGain()
      const t = t0 + i * 0.055
      o.frequency.setValueAtTime(f, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
      o.connect(g)
      g.connect(lp)
      o.start(t)
      o.stop(t + 0.2)
    })
  }

  /** Broad chord + shimmer — Legendary gold. */
  _playDiscoveryLegendary() {
    const t0 = this.audioCtx.currentTime
    const master = this._discoveryMasterGain(0.16)
    const lp = this.audioCtx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 6200
    lp.Q.value = 0.45
    lp.connect(master)

    const chord = [261.63, 329.63, 392, 523.25]
    chord.forEach((f, i) => {
      const o = this.audioCtx.createOscillator()
      o.type = 'sine'
      const g = this.audioCtx.createGain()
      const t = t0 + i * 0.028
      o.frequency.setValueAtTime(f, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.042, t + 0.035)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55)
      o.connect(g)
      g.connect(lp)
      o.start(t)
      o.stop(t + 0.65)
    })

    const sh = this.audioCtx.createOscillator()
    sh.type = 'sine'
    const sg = this.audioCtx.createGain()
    sh.frequency.setValueAtTime(1760, t0 + 0.08)
    sh.frequency.exponentialRampToValueAtTime(3520, t0 + 0.28)
    sg.gain.setValueAtTime(0.0001, t0 + 0.08)
    sg.gain.exponentialRampToValueAtTime(0.028, t0 + 0.12)
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42)
    sh.connect(sg)
    sg.connect(lp)
    sh.start(t0 + 0.08)
    sh.stop(t0 + 0.45)

    const nbuf = this.audioCtx.createBuffer(1, this.audioCtx.sampleRate * 0.15, this.audioCtx.sampleRate)
    const nd = nbuf.getChannelData(0)
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.35
    const ns = this.audioCtx.createBufferSource()
    ns.buffer = nbuf
    const nf = this.audioCtx.createBiquadFilter()
    nf.type = 'bandpass'
    nf.frequency.value = 2200
    nf.Q.value = 0.85
    const ng = this.audioCtx.createGain()
    ng.gain.setValueAtTime(0.0001, t0 + 0.05)
    ng.gain.exponentialRampToValueAtTime(0.022, t0 + 0.08)
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22)
    ns.connect(nf)
    nf.connect(ng)
    ng.connect(lp)
    ns.start(t0 + 0.05)
    ns.stop(t0 + 0.24)
  }

  /** Dry thud + dull glint — junk. */
  _playDiscoveryJunk() {
    const t0 = this.audioCtx.currentTime
    const master = this._discoveryMasterGain(0.12)

    const o = this.audioCtx.createOscillator()
    o.type = 'square'
    const og = this.audioCtx.createGain()
    o.frequency.setValueAtTime(62, t0)
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.11)
    og.gain.setValueAtTime(0.0001, t0)
    og.gain.exponentialRampToValueAtTime(0.05, t0 + 0.018)
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12)
    o.connect(og)
    og.connect(master)
    o.start(t0)
    o.stop(t0 + 0.14)

    const nbuf = this.audioCtx.createBuffer(1, this.audioCtx.sampleRate * 0.06, this.audioCtx.sampleRate)
    const nd = nbuf.getChannelData(0)
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.4
    const ns = this.audioCtx.createBufferSource()
    ns.buffer = nbuf
    const nf = this.audioCtx.createBiquadFilter()
    nf.type = 'bandpass'
    nf.frequency.value = 640
    nf.Q.value = 1.1
    const ng = this.audioCtx.createGain()
    ng.gain.setValueAtTime(0.0001, t0 + 0.04)
    ng.gain.exponentialRampToValueAtTime(0.035, t0 + 0.055)
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1)
    ns.connect(nf)
    nf.connect(ng)
    ng.connect(master)
    ns.start(t0 + 0.04)
    ns.stop(t0 + 0.11)
  }

  digSound() {
    // Short tactile dig "thunk" with a little grit (no external files).
    if (!this.audioEnabled || !this.audioCtx) return
    if (this.audioCtx.state === 'suspended') return

    const t0 = this.audioCtx.currentTime
    const t1 = t0 + 0.09

    // Low thud
    const osc = this.audioCtx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(110, t0)
    osc.frequency.exponentialRampToValueAtTime(70, t1)

    const thudGain = this.audioCtx.createGain()
    thudGain.gain.setValueAtTime(0.0001, t0)
    thudGain.gain.exponentialRampToValueAtTime(0.05, t0 + 0.01)
    thudGain.gain.exponentialRampToValueAtTime(0.0001, t1)

    // Grit (filtered noise)
    const noiseBuffer = this.audioCtx.createBuffer(1, this.audioCtx.sampleRate * 0.08, this.audioCtx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.6
    const noise = this.audioCtx.createBufferSource()
    noise.buffer = noiseBuffer

    const gritFilter = this.audioCtx.createBiquadFilter()
    gritFilter.type = 'bandpass'
    gritFilter.frequency.value = 680
    gritFilter.Q.value = 0.9

    const gritGain = this.audioCtx.createGain()
    gritGain.gain.setValueAtTime(0.0001, t0)
    gritGain.gain.exponentialRampToValueAtTime(0.018, t0 + 0.008)
    gritGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06)

    osc.connect(thudGain)
    thudGain.connect(this.audioCtx.destination)

    noise.connect(gritFilter)
    gritFilter.connect(gritGain)
    gritGain.connect(this.audioCtx.destination)

    osc.start(t0)
    osc.stop(t1)
    noise.start(t0)
    noise.stop(t0 + 0.08)
  }

  /**
   * Raster grass onto sand in a 50×50 opaque tile so baked map textures upload cleanly to WebGL
   * (straight-alpha / premultiplied mismatches on large transparent canvases were showing as solid black).
   */
  ensureOpaqueGrassTerrainTile() {
    if (this.textures.exists(GROUND_GRASS_OPAQUE_KEY)) return
    if (!this.textures.exists(GROUND_GRASS_KEY)) return
    const src = this.textures.get(GROUND_GRASS_KEY).getSourceImage()
    if (!src) return
    const ts = DIG_WORLD_TILE
    const sw = Math.max(1, src.naturalWidth || src.width || ts)
    const sh = Math.max(1, src.naturalHeight || src.height || ts)
    const c = document.createElement('canvas')
    c.width = ts
    c.height = ts
    const x = c.getContext('2d', { alpha: false })
    x.fillStyle = '#FFDE91'
    x.fillRect(0, 0, ts, ts)
    const ox = Math.floor((ts - sw) / 2)
    const oy = Math.floor((ts - sh) / 2)
    x.drawImage(src, 0, 0, sw, sh, ox, oy, sw, sh)
    this.textures.addCanvas(GROUND_GRASS_OPAQUE_KEY, c)
  }

  buildBakedBackground(worldWidth, worldHeight, grassTileKeys = new Set()) {
    this.ensureOpaqueGrassTerrainTile()
    const tileSize = 1024
    const cols = Math.ceil(worldWidth / tileSize)
    const rows = Math.ceil(worldHeight / tileSize)

    if (this.backgroundTiles) {
      this.backgroundTiles.destroy(true)
      this.backgroundTiles = undefined
    }
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const bk = `bg_${tx}_${ty}`
        if (this.textures.exists(bk)) this.textures.remove(bk)
      }
    }

    // One group for all tiles (static by nature; nothing updates per frame)
    this.backgroundTiles = this.add.group()

    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const x0 = tx * tileSize
        const y0 = ty * tileSize
        const w = Math.min(tileSize, worldWidth - x0)
        const h = Math.min(tileSize, worldHeight - y0)

        const key = `bg_${tx}_${ty}`
        this.textures.addCanvas(key, this.renderBackgroundTileToCanvas(key, x0, y0, w, h, grassTileKeys))

        const img = this.add.image(x0, y0, key).setOrigin(0, 0)
        img.setDepth(DEPTH_TERRAIN)
        this.backgroundTiles.add(img)
      }
    }
  }

  displayHeightForTextureWidth(textureKey, targetW) {
    if (!this.textures.exists(textureKey)) return 0
    const tex = this.textures.get(textureKey)
    const fr = tex.get()
    const iw = fr.width
    const ih = fr.height
    if (!iw || !ih) return 0
    return (targetW / iw) * ih
  }

  /** Bushes + trees as world sprites (depth synced each frame with the player). */
  spawnFloraSprites(props) {
    if (this.floraSprites) {
      for (const s of this.floraSprites) s.destroy()
    }
    this.floraSprites = []

    for (const b of props.bushes || []) {
      if (!this.textures.exists('bush_001')) continue
      const dh = this.displayHeightForTextureWidth('bush_001', b.w)
      if (!dh) continue
      const img = this.add
        .image(b.x, b.y, 'bush_001')
        .setOrigin(0.5, BUSH_ANCHOR_Y)
        .setDisplaySize(b.w, dh)
      this.floraSprites.push(img)
    }

    if (this.textures.exists(TREE_SPRITE_KEY)) {
      for (const t of props.trees || []) {
        if (!t || typeof t.x !== 'number' || typeof t.y !== 'number' || typeof t.w !== 'number') continue
        const dh = this.displayHeightForTextureWidth(TREE_SPRITE_KEY, t.w)
        if (!dh) continue
        const img = this.add
          .image(t.x, t.y, TREE_SPRITE_KEY)
          .setOrigin(0.5, 1)
          .setDisplaySize(t.w, dh)
        this.floraSprites.push(img)
      }
    }
  }

  /** Decorative emu + kangaroo: clustered spawns, no physics; see `updateWildlife`. */
  spawnAmbientWildlife(worldWidth, worldHeight) {
    if (this.wildlife) {
      for (const w of this.wildlife) {
        if (w.sprite?.destroy) w.sprite.destroy()
      }
    }
    this.wildlife = []
    if (!this.textures.exists(WILDLIFE_EMU_KEY) || !this.textures.exists(WILDLIFE_KANGAROO_KEY)) return

    const margin = 130
    const rng = new Phaser.Math.RandomDataGenerator(['wildlife', this.worldSeed])
    const nClusters = 5 + rng.integerInRange(0, 2)
    const centers = []
    for (let c = 0; c < nClusters; c++) {
      centers.push({
        x: rng.realInRange(margin, worldWidth - margin),
        y: rng.realInRange(margin, worldHeight - margin)
      })
    }

    const place = (textureKey, displayW, idx, label) => {
      const cr = centers[rng.integerInRange(0, centers.length - 1)]
      const ox = rng.realInRange(-105, 105)
      const oy = rng.realInRange(-92, 92)
      const x = Phaser.Math.Clamp(cr.x + ox, margin, worldWidth - margin)
      const y = Phaser.Math.Clamp(cr.y + oy, margin, worldHeight - margin)
      const img = this.add.image(x, y, textureKey).setOrigin(0.5, 1)
      const dh = this.displayHeightForTextureWidth(textureKey, displayW)
      if (dh) img.setDisplaySize(displayW, dh)
      const wRng = new Phaser.Math.RandomDataGenerator(['wild-ai', this.worldSeed, label, idx])
      const canFlee = wRng.frac() < 0.58
      let fleeStartPx = 140
      let fleeSafePx = 380
      let fleeSp = 100
      let fleeCap = 115
      let fleeMaxMs = 4500
      let fleeCommitChance = 0.55
      if (canFlee) {
        fleeStartPx = wRng.realInRange(72, 248)
        fleeSafePx = fleeStartPx + wRng.realInRange(48, 300)
        fleeSp = wRng.realInRange(62, 158)
        fleeCap = wRng.realInRange(fleeSp * 1.05, fleeSp * 1.38)
        fleeMaxMs = wRng.integerInRange(1900, 8200)
        fleeCommitChance = wRng.realInRange(0.16, 0.9)
      }
      this.wildlife.push({
        sprite: img,
        vx: 0,
        vy: 0,
        mode: 'idle',
        nextDecisionAt: this.time.now + rng.integerInRange(400, 5200) + idx * 120,
        targetX: x,
        targetY: y,
        fleeSince: 0,
        rng: wRng,
        canFlee,
        fleeStart2: canFlee ? fleeStartPx * fleeStartPx : Infinity,
        fleeSafe2: canFlee ? fleeSafePx * fleeSafePx : 0,
        fleeSp,
        fleeCap,
        fleeMaxMs,
        fleeCommitChance,
        nextFleeAttemptAt: 0
      })
    }

    for (let i = 0; i < 10; i++) place(WILDLIFE_EMU_KEY, 56, i, 'emu')
    for (let i = 0; i < 10; i++) place(WILDLIFE_KANGAROO_KEY, 55, i, 'roo')
  }

  /**
   * Slow wander + idle pauses; optional flee from player (per-creature odds, distances, and speed).
   */
  updateWildlife(dt) {
    if (!this.wildlife?.length || !this.player) return
    const px = this.player.x
    const py = this.player.y
    const b = this.physics.world.bounds
    const margin = 72
    const wmin = b.x + margin
    const wmax = b.x + b.width - margin
    const ymin = b.y + margin
    const ymax = b.y + b.height - margin
    const now = this.time.now
    const frozen = this.encounterOpen || this.bagOpen

    const wanderSp = 17

    for (const w of this.wildlife) {
      const s = w.sprite
      if (!s?.active) continue

      if (frozen) {
        w.vx = 0
        w.vy = 0
        continue
      }

      const dx = s.x - px
      const dy = s.y - py
      const d2 = dx * dx + dy * dy

      if (w.mode === 'flee') {
        if (d2 > w.fleeSafe2 || now - w.fleeSince > w.fleeMaxMs) {
          w.mode = 'idle'
          w.vx = 0
          w.vy = 0
          w.nextDecisionAt = now + w.rng.integerInRange(1600, 4800)
          w.nextFleeAttemptAt = 0
        }
      } else if (w.canFlee && d2 < w.fleeStart2 && d2 > 6) {
        if (now >= (w.nextFleeAttemptAt || 0)) {
          if (w.rng.frac() < w.fleeCommitChance) {
            w.mode = 'flee'
            w.fleeSince = now
            w.nextFleeAttemptAt = 9e8
          } else {
            w.nextFleeAttemptAt = now + w.rng.integerInRange(140, 1500)
          }
        }
      } else if (w.canFlee && d2 > w.fleeStart2 * 1.8225) {
        w.nextFleeAttemptAt = 0
      }

      let wantX = 0
      let wantY = 0

      if (w.mode === 'flee' && d2 > 9) {
        const inv = 1 / Math.sqrt(d2)
        wantX = dx * inv * w.fleeSp
        wantY = dy * inv * w.fleeSp
      } else if (w.mode === 'wander') {
        const tdx = w.targetX - s.x
        const tdy = w.targetY - s.y
        const td = Math.hypot(tdx, tdy)
        if (td < 12) {
          w.mode = 'idle'
          w.vx = 0
          w.vy = 0
          w.nextDecisionAt = now + w.rng.integerInRange(2200, 5600)
        } else {
          wantX = (tdx / td) * wanderSp
          wantY = (tdy / td) * wanderSp
        }
      } else if (w.mode === 'idle' && now >= w.nextDecisionAt) {
        if (w.rng.frac() < 0.36) {
          const ang = w.rng.frac() * Math.PI * 2
          const dist = w.rng.realInRange(40, 96)
          w.targetX = Phaser.Math.Clamp(s.x + Math.cos(ang) * dist, wmin, wmax)
          w.targetY = Phaser.Math.Clamp(s.y + Math.sin(ang) * dist, ymin, ymax)
          w.mode = 'wander'
          w.nextDecisionAt = now + 1e9
        } else {
          w.nextDecisionAt = now + w.rng.integerInRange(1800, 4600)
        }
      }

      const steer = w.mode === 'flee' ? 0.1 : w.mode === 'wander' ? 0.052 : 0.078
      const k = 1 - Math.pow(1 - steer, dt * 60)
      w.vx = Phaser.Math.Linear(w.vx, wantX, k)
      w.vy = Phaser.Math.Linear(w.vy, wantY, k)

      if (w.mode === 'idle') {
        w.vx *= Math.pow(0.9, dt * 60)
        w.vy *= Math.pow(0.9, dt * 60)
      }

      const cap = w.mode === 'flee' ? w.fleeCap : w.mode === 'wander' ? 18 : 5
      let sp = Math.hypot(w.vx, w.vy)
      if (sp > cap) {
        const inv = cap / sp
        w.vx *= inv
        w.vy *= inv
      }

      s.x += w.vx * dt
      s.y += w.vy * dt
      if (s.x < wmin) s.x = wmin
      else if (s.x > wmax) s.x = wmax
      if (s.y < ymin) s.y = ymin
      else if (s.y > ymax) s.y = ymax
    }
  }

  /**
   * Depth from world Y at sprite feet (bottom edge): `y + displayHeight * (1 - originY)`.
   * Player default origin (0.5, 0.5) → `y + displayHeight * 0.5`; trees/bushes use their set origins.
   */
  ySortDepthValue(obj) {
    const h = obj.displayHeight || 0
    const oy = typeof obj.originY === 'number' ? obj.originY : 0.5
    const feetY = obj.y + h * (1 - oy)
    return Math.floor(feetY)
  }

  syncDetectorReadoutPosition() {
    if (!this.detectorReadout || !this.player) return
    const dw = this.player.displayWidth
    const dh = this.player.displayHeight
    this.detectorReadout.setPosition(this.player.x + dw * 0.5 + 2, this.player.y - dh * 0.5 - 2)
  }

  syncDepthObjects() {
    if (!this.depthObjects) return
    for (const o of this.depthObjects) {
      if (!o || !o.active) continue
      o.setDepth(this.ySortDepthValue(o))
    }
  }

  renderBackgroundTileToCanvas(key, x0, y0, w, h, grassTileKeys = new Set()) {
    const ground = '#FFDE91'
    const ts = DIG_WORLD_TILE

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { alpha: false })

    ctx.fillStyle = ground
    ctx.fillRect(0, 0, w, h)

    if (grassTileKeys.size === 0 || !this.textures.exists(GROUND_GRASS_OPAQUE_KEY)) return canvas

    const grassImg = this.textures.get(GROUND_GRASS_OPAQUE_KEY).getSourceImage()
    if (!grassImg) return canvas
    const gw = grassImg.naturalWidth || grassImg.width || ts
    const gh = grassImg.naturalHeight || grassImg.height || ts
    if (!gw || !gh) return canvas

    const tx0 = Math.floor(x0 / ts)
    const tx1 = Math.ceil((x0 + w) / ts)
    const ty0 = Math.floor(y0 / ts)
    const ty1 = Math.ceil((y0 + h) / ts)

    const prevSmooth = ctx.imageSmoothingEnabled
    ctx.imageSmoothingEnabled = false

    for (let ty = ty0; ty < ty1; ty++) {
      for (let tx = tx0; tx < tx1; tx++) {
        if (!grassTileKeys.has(`${tx},${ty}`)) continue
        const wx0 = tx * ts
        const wy0 = ty * ts
        const ix0 = Math.max(0, wx0 - x0)
        const iy0 = Math.max(0, wy0 - y0)
        const ix1 = Math.min(w, wx0 + ts - x0)
        const iy1 = Math.min(h, wy0 + ts - y0)
        const dw = ix1 - ix0
        const dh = iy1 - iy0
        if (dw <= 0 || dh <= 0) continue

        // ~1 in 3 tiles: vertical flip (deterministic from grid coords)
        const flipV = ((tx * 19 + ty * 23) % 3) === 0

        const ccx = wx0 - x0 + ts * 0.5
        const ccy = wy0 - y0 + ts * 0.5

        ctx.save()
        ctx.beginPath()
        ctx.rect(ix0, iy0, dw, dh)
        ctx.clip()
        ctx.translate(ccx, ccy)
        if (flipV) ctx.scale(1, -1)
        ctx.drawImage(grassImg, 0, 0, gw, gh, -gw * 0.5, -gh * 0.5, gw, gh)
        ctx.restore()
      }
    }

    ctx.imageSmoothingEnabled = prevSmooth

    return canvas
  }

  generatePropsData(worldWidth, worldHeight) {
    const cell = DIG_WORLD_TILE
    const bushes = []
    const nCellX = Math.floor(worldWidth / cell)
    const nCellY = Math.floor(worldHeight / cell)
    /** Sparse grid bushes only; must match tree loop skip below. */
    const BUSH_SCATTER_FRAC = 0.0075
    const edgeM = 140
    const clampWorld = (v, lo, hi) => Phaser.Math.Clamp(v, lo, hi)

    /** Uniform random point in an axis-aligned ellipse (sqrt rule for area-uniform radius). */
    const pointInEllipse = (rng, cx, cy, rx, ry) => {
      const ang = rng.frac() * Math.PI * 2
      const rad = Math.sqrt(rng.frac())
      return {
        x: cx + Math.cos(ang) * rx * rad,
        y: cy + Math.sin(ang) * ry * rad
      }
    }

    // Big bush patches: large elliptical clusters (deterministic per seed).
    const bushPatches = []
    const area = worldWidth * worldHeight
    const patchCount = Phaser.Math.Clamp(Math.floor(area / 6e6) + 8, 11, 18)
    for (let pi = 0; pi < patchCount; pi++) {
      const prng = new Phaser.Math.RandomDataGenerator(['prospector-bush-patch', this.worldSeed, pi])
      const pcx = prng.realInRange(edgeM, worldWidth - edgeM)
      const pcy = prng.realInRange(edgeM, worldHeight - edgeM)
      const rx = prng.realInRange(160, 340)
      const ry = prng.realInRange(135, 300)
      bushPatches.push({ cx: pcx, cy: pcy, rx, ry })
      const nInPatch = prng.integerInRange(22, 48)
      for (let bi = 0; bi < nInPatch; bi++) {
        const brng = new Phaser.Math.RandomDataGenerator(['prospector-bush-patch-bush', this.worldSeed, pi, bi])
        const p = pointInEllipse(brng, pcx, pcy, rx, ry)
        const x = clampWorld(p.x, edgeM * 0.5, worldWidth - edgeM * 0.5)
        const y = clampWorld(p.y, edgeM * 0.5, worldHeight - edgeM * 0.5)
        bushes.push({
          x,
          y,
          w: brng.realInRange(38, 58)
        })
      }
    }

    // Terrain grass under big bush patches: same 50px tile grid as digging (`tileKey` format).
    const grassTileKeys = new Set()
    const wts = DIG_WORLD_TILE
    for (const p of bushPatches) {
      const { cx, cy, rx, ry } = p
      const txStart = Math.max(0, Math.floor((cx - rx) / wts))
      const txEnd = Math.min(Math.ceil(worldWidth / wts), Math.ceil((cx + rx) / wts))
      const tyStart = Math.max(0, Math.floor((cy - ry) / wts))
      const tyEnd = Math.min(Math.ceil(worldHeight / wts), Math.ceil((cy + ry) / wts))
      const invRx = 1 / Math.max(rx, 1e-6)
      const invRy = 1 / Math.max(ry, 1e-6)
      for (let tx = txStart; tx < txEnd; tx++) {
        for (let ty = tyStart; ty < tyEnd; ty++) {
          const mx = tx * wts + wts * 0.5
          const my = ty * wts + wts * 0.5
          const dx = (mx - cx) * invRx
          const dy = (my - cy) * invRy
          if (dx * dx + dy * dy <= 1) grassTileKeys.add(`${tx},${ty}`)
        }
      }
    }

    // Sparse singletons between patches (~0.75% of cells; patches carry most of the foliage)
    for (let ty = 2; ty < nCellY - 2; ty++) {
      for (let tx = 2; tx < nCellX - 2; tx++) {
        const cellRng = new Phaser.Math.RandomDataGenerator(['prospector-bush', this.worldSeed, tx, ty])
        if (cellRng.frac() >= BUSH_SCATTER_FRAC) continue
        const ox = cellRng.realInRange(-8, 8)
        const oy = cellRng.realInRange(-8, 8)
        const cx = tx * cell + cell * 0.5 + ox
        const cy = ty * cell + cell * 0.5 + oy
        bushes.push({
          x: cx,
          y: cy,
          w: cellRng.realInRange(42, 54)
        })
      }
    }

    const trees = []
    // Sparse trees: skip scatter-bush cells; ~0.7% of remaining cells (2× prior density)
    for (let ty = 4; ty < nCellY - 4; ty++) {
      for (let tx = 4; tx < nCellX - 4; tx++) {
        const bushRng = new Phaser.Math.RandomDataGenerator(['prospector-bush', this.worldSeed, tx, ty])
        if (bushRng.frac() < BUSH_SCATTER_FRAC) continue
        const treeRng = new Phaser.Math.RandomDataGenerator(['prospector-tree', this.worldSeed, tx, ty])
        if (treeRng.frac() >= 0.007) continue
        const ox = treeRng.realInRange(-14, 14)
        const oy = treeRng.realInRange(-10, 8)
        trees.push({
          x: tx * cell + cell * 0.5 + ox,
          y: (ty + 1) * cell - 3 + oy,
          w: treeRng.realInRange(144, 196)
        })
      }
    }

    // Extra grass tiles: biased near bushes/trees, plus a little open-ground scatter (same tile grid).
    const floraRefs = []
    for (const b of bushes) floraRefs.push({ x: b.x, y: b.y })
    for (const t of trees) floraRefs.push({ x: t.x, y: t.y })
    if (floraRefs.length) {
      for (let i = 0; i < 1200; i++) {
        const grng = new Phaser.Math.RandomDataGenerator(['prospector-grass-flora', this.worldSeed, i])
        if (grng.frac() > 0.48) continue
        const f = floraRefs[grng.integerInRange(0, floraRefs.length - 1)]
        const ox = grng.realInRange(-125, 125)
        const oy = grng.realInRange(-105, 105)
        const tx = Math.floor((f.x + ox) / wts)
        const ty = Math.floor((f.y + oy) / wts)
        if (tx >= 1 && ty >= 1 && tx < nCellX - 1 && ty < nCellY - 1) grassTileKeys.add(`${tx},${ty}`)
      }
    }
    for (let i = 0; i < 220; i++) {
      const grng = new Phaser.Math.RandomDataGenerator(['prospector-grass-open', this.worldSeed, i])
      if (grng.frac() > 0.06) continue
      const tx = grng.integerInRange(3, nCellX - 4)
      const ty = grng.integerInRange(3, nCellY - 4)
      grassTileKeys.add(`${tx},${ty}`)
    }

    return { bushes, trees, bushPatches, grassTileKeys }
  }

  /**
   * Appends one `tree-001` spot to `props.trees` (spawned as a sprite) near `(px, py)`.
   * Does not touch `props.bushes` / `bush_001`.
   */
  ensureNearPlayerTree(props, px, py, worldWidth, worldHeight) {
    const trees = props.trees || (props.trees = [])
    const cell = DIG_WORLD_TILE
    const treeRng = new Phaser.Math.RandomDataGenerator(['prospector-near-tree', this.worldSeed])
    const ty = Math.floor(py / cell)
    const treeY = (ty + 1) * cell - 3 + treeRng.realInRange(-4, 6)
    const w = treeRng.realInRange(144, 196)
    const dir = treeRng.frac() < 0.5 ? -1 : 1
    const offset = treeRng.realInRange(92, 168)
    const margin = Math.max(w * 0.5 + 12, 100)
    const treeX = Phaser.Math.Clamp(px + offset * dir, margin, worldWidth - margin)
    trees.push({ x: treeX, y: treeY, w })
  }

  createBuriedGoldPiece(rng, x, y, clusterMode, weightGrams) {
    const rarity = this.rarityFromWeight(weightGrams)
    const value = this.valueFromWeight(weightGrams, rarity)
    let depth = this.rollGoldDepthLayers(rng, weightGrams, rarity)
    if (clusterMode === 'shallow' && rng.frac() < 0.74) {
      depth = Math.min(depth, rng.integerInRange(5, 11))
    } else if (clusterMode === 'deep' && rng.frac() < 0.65) {
      depth = Math.max(depth, rng.integerInRange(12, 22))
    }
    depth = Phaser.Math.Clamp(depth, 5, this.dig.maxDepth)

    const node = this.add.circle(x, y, 8, 0xcaa33a, 1).setVisible(false).setDepth(DEPTH_REVEALED_FIND)
    const ring = this.add.circle(x, y, 14).setStrokeStyle(2, 0xffe08a, 0.85).setVisible(false).setDepth(DEPTH_REVEALED_FIND)
    return {
      type: 'gold',
      x,
      y,
      weightGrams,
      rarity,
      value,
      depth,
      revealed: false,
      node,
      ring
    }
  }

  createBuriedJunkPiece(rng, x, y) {
    const junk = this.rollJunk(rng)
    const weightGrams = this.rollJunkWeightGrams(rng, junk)
    const rarity = this.junkRarity(junk)
    const value = this.junkValue(weightGrams, rarity)
    const depth = this.rollJunkDepthLayers(rng)
    const node = this.add.circle(x, y, 7, 0x8a8476, 1).setVisible(false).setDepth(DEPTH_REVEALED_FIND)
    const ring = this.add.circle(x, y, 13).setStrokeStyle(2, 0x9b947f, 0.75).setVisible(false).setDepth(DEPTH_REVEALED_FIND)
    return {
      type: 'junk',
      x,
      y,
      weightGrams,
      rarity,
      value,
      depth,
      junk,
      revealed: false,
      node,
      ring
    }
  }

  /**
   * After procedural fill, ensure every map has one buried item per gold tier + junk.
   * Adds only missing kinds (does not replace random spawns). Uses free tiles when possible.
   */
  ensureGuaranteedBuriedTargets(targets, rng, margin, worldWidth, worldHeight, spawnUniform) {
    const tileKey = (px, py) => {
      const t = this.getTileAt(px, py)
      return `${t.tx},${t.ty}`
    }
    const used = new Set()
    for (const t of targets) {
      used.add(tileKey(t.x, t.y))
    }

    const pickPoint = () => {
      for (let i = 0; i < 120; i++) {
        const p = spawnUniform()
        const k = tileKey(p.x, p.y)
        if (!used.has(k)) {
          used.add(k)
          return p
        }
      }
      const p = spawnUniform()
      used.add(tileKey(p.x, p.y))
      return p
    }

    const countGoldRarity = (name) =>
      targets.reduce(
        (n, t) => n + (t.type === 'gold' && !t.revealed && (t.rarity?.name || 'Common') === name ? 1 : 0),
        0
      )
    const countJunk = () => targets.reduce((n, t) => n + (t.type === 'junk' && !t.revealed ? 1 : 0), 0)

    const weightForTier = (tier) => {
      const r = new Phaser.Math.RandomDataGenerator(['prospector-guarantee', this.worldSeed, tier])
      if (tier === 'Common') return r.realInRange(0.38, 1.1)
      if (tier === 'Uncommon') return r.realInRange(1.28, 3.88)
      if (tier === 'Rare') return r.realInRange(4.25, 8.85)
      if (tier === 'Epic') return r.realInRange(10.6, 26)
      return r.realInRange(31, 52)
    }

    const tiers = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']
    for (const tier of tiers) {
      let need = 1 - countGoldRarity(tier)
      while (need-- > 0) {
        const p = pickPoint()
        targets.push(this.createBuriedGoldPiece(rng, p.x, p.y, 'standard', weightForTier(tier)))
      }
    }

    let jNeed = 1 - countJunk()
    while (jNeed-- > 0) {
      const p = pickPoint()
      targets.push(this.createBuriedJunkPiece(rng, p.x, p.y))
    }
  }

  rollShallowClusterGrams(rng) {
    // Tiny paydirt: keeps shallow patches from reading like “jackpot fields”.
    const u = rng.frac() * 0.998
    const g = -Math.log(1 - u) * 0.4
    return Phaser.Math.Clamp(g * rng.realInRange(0.82, 1.12), 0.06, 7.5)
  }

  spawnHiddenTargets(worldWidth, worldHeight, counts) {
    const rng = new Phaser.Math.RandomDataGenerator(['prospector-targets', this.worldSeed])
    const targets = []
    const margin = 80

    const spawnUniform = () => ({
      x: rng.realInRange(margin, worldWidth - margin),
      y: rng.realInRange(margin, worldHeight - margin)
    })

    const minAnchorSep = rng.realInRange(760, 1120)
    const pickClusterAnchor = (existing) => {
      for (let tries = 0; tries < 120; tries++) {
        const p = spawnUniform()
        let ok = true
        for (const e of existing) {
          if (Phaser.Math.Distance.Between(p.x, p.y, e.x, e.y) < minAnchorSep) {
            ok = false
            break
          }
        }
        if (ok) return p
      }
      return spawnUniform()
    }

    const clusterPointNear = (ax, ay, used, minDist) => {
      for (let tries = 0; tries < 45; tries++) {
        const ang = rng.realInRange(0, Math.PI * 2)
        const rad = rng.realInRange(28, 138)
        const x = Phaser.Math.Clamp(ax + Math.cos(ang) * rad, margin, worldWidth - margin)
        const y = Phaser.Math.Clamp(ay + Math.sin(ang) * rad, margin, worldHeight - margin)
        let ok = true
        for (const u of used) {
          if (Phaser.Math.Distance.Between(x, y, u.x, u.y) < minDist) ok = false
        }
        if (ok) return { x, y }
      }
      return { x: ax, y: ay }
    }

    const addGold = (x, y, clusterMode) => {
      const weightGrams =
        clusterMode === 'shallow' ? this.rollShallowClusterGrams(rng) : this.rollNuggetWeightGrams(rng)
      targets.push(this.createBuriedGoldPiece(rng, x, y, clusterMode, weightGrams))
    }

    const addJunk = (x, y) => {
      targets.push(this.createBuriedJunkPiece(rng, x, y))
    }

    let goldLeft = counts.gold
    let junkLeft = counts.junk

    const anchors = []
    const nClusters = rng.integerInRange(6, 9)
    for (let c = 0; c < nClusters; c++) {
      anchors.push(pickClusterAnchor(anchors))
    }

    for (const anchor of anchors) {
      if (goldLeft <= 0 && junkLeft <= 0) break
      const roll = rng.frac()
      const usedLocal = [{ x: anchor.x, y: anchor.y }]

      if (roll < 0.36 && goldLeft > 0) {
        // Shallow patch: small nuggets, still mid-depth (not surface paydirt)
        const n = rng.integerInRange(2, 4)
        for (let i = 0; i < n && goldLeft > 0; i++) {
          const p = clusterPointNear(anchor.x, anchor.y, usedLocal, 36)
          usedLocal.push(p)
          addGold(p.x, p.y, 'shallow')
          goldLeft--
        }
      } else if (roll < 0.58 && goldLeft > 0) {
        // Deeper pocket: fewer pieces, normal weight roll (legendary odds unchanged)
        const n = rng.integerInRange(2, 3)
        for (let i = 0; i < n && goldLeft > 0; i++) {
          const p = clusterPointNear(anchor.x, anchor.y, usedLocal, 42)
          usedLocal.push(p)
          addGold(p.x, p.y, 'deep')
          goldLeft--
        }
      } else {
        // Mixed dig site: gold + junk — detector stays ambiguous
        const gN = goldLeft > 0 ? rng.integerInRange(1, 2) : 0
        const jN = junkLeft > 0 ? rng.integerInRange(1, 3) : 0
        for (let i = 0; i < gN && goldLeft > 0; i++) {
          const p = clusterPointNear(anchor.x, anchor.y, usedLocal, 34)
          usedLocal.push(p)
          addGold(p.x, p.y, 'standard')
          goldLeft--
        }
        for (let i = 0; i < jN && junkLeft > 0; i++) {
          const p = clusterPointNear(anchor.x, anchor.y, usedLocal, 32)
          usedLocal.push(p)
          addJunk(p.x, p.y)
          junkLeft--
        }
      }
    }

    while (goldLeft > 0) {
      const { x, y } = spawnUniform()
      addGold(x, y, 'standard')
      goldLeft--
    }

    while (junkLeft > 0) {
      const { x, y } = spawnUniform()
      addJunk(x, y)
      junkLeft--
    }

    this.ensureGuaranteedBuriedTargets(targets, rng, margin, worldWidth, worldHeight, spawnUniform)

    return targets
  }

  /**
   * Gold burial depth: all nuggets at least ~5 layers; ~72% land in 5–15 digs (triangular toward ~10).
   * Tails go deeper; heavier pieces and higher tiers skew slightly deeper. No “surface nugget” outliers.
   */
  rollGoldDepthLayers(rng, weightGrams, rarity) {
    const maxD = this.dig.maxDepth
    const name = rarity?.name || 'Common'

    let d
    const u = rng.frac()
    if (u < 0.72) {
      const a = rng.integerInRange(5, 15)
      const b = rng.integerInRange(5, 15)
      d = Math.round((a + b) / 2)
      d = Phaser.Math.Clamp(d, 5, 15)
    } else if (u < 0.88) {
      d = rng.integerInRange(16, 26)
    } else if (u < 0.965) {
      d = rng.integerInRange(22, 38)
    } else if (u < 0.993) {
      d = rng.integerInRange(36, Math.min(55, maxD))
    } else {
      d = rng.integerInRange(Math.min(44, maxD - 1), maxD)
    }

    if (name === 'Legendary' && rng.frac() < 0.36) d += rng.integerInRange(2, 10)
    else if (name === 'Epic' && rng.frac() < 0.27) d += rng.integerInRange(1, 7)
    else if (name === 'Rare' && rng.frac() < 0.2) d += rng.integerInRange(0, 5)
    else if (name === 'Uncommon' && rng.frac() < 0.14) d += rng.integerInRange(0, 3)
    else if (name === 'Common' && rng.frac() < 0.08) d += rng.integerInRange(0, 2)

    const massT = Phaser.Math.Clamp(Math.log1p(weightGrams) / Math.log1p(220), 0, 1)
    if (rng.frac() < 0.46 * massT) d += rng.integerInRange(1, 5)

    d = Phaser.Math.Clamp(d, 5, maxD)
    if (rng.frac() < 0.18) d += rng.integerInRange(-1, 1)
    return Phaser.Math.Clamp(d, 5, maxD)
  }

  /** Junk can land anywhere 1..maxDepth; mixes shallow ambiguity with rare deep decoys. */
  rollJunkDepthLayers(rng) {
    const maxD = this.dig.maxDepth
    const u = rng.frac()
    let d
    if (u < 0.32) d = rng.integerInRange(1, maxD)
    else if (u < 0.7) d = rng.integerInRange(2, 14)
    else if (u < 0.86) d = rng.integerInRange(6, 26)
    else if (u < 0.95) d = rng.integerInRange(12, maxD)
    else d = rng.integerInRange(24, maxD)
    if (rng.frac() < 0.2) d = rng.integerInRange(1, maxD)
    if (rng.frac() < 0.08) d = rng.integerInRange(Math.max(1, maxD - 8), maxD)
    return Phaser.Math.Clamp(d, 1, maxD)
  }

  rollJunk(rng) {
    // Weighted selection; keep uncertainty high.
    const items = [
      { id: 'horseshoe', name: 'Rusted horseshoe', w: 18, funny: false },
      { id: 'casing', name: 'Old bullet casing', w: 20, funny: false },
      { id: 'nail', name: 'Bent nail', w: 22, funny: false },
      { id: 'tin', name: 'Tin scrap', w: 24, funny: false },
      { id: 'watch', name: 'Broken watch', w: 6, funny: true },
      { id: 'cap', name: 'Bottle cap', w: 10, funny: true }
    ]

    const total = items.reduce((s, it) => s + it.w, 0)
    let t = rng.realInRange(0, total)
    for (const it of items) {
      t -= it.w
      if (t <= 0) return it
    }
    return items[0]
  }

  rollJunkWeightGrams(rng, junk) {
    // Mostly light-ish, with occasional heavier bits (horseshoe, tin).
    const base = -Math.log(1 - rng.frac()) * 8
    const bump =
      junk.id === 'horseshoe'
        ? rng.realInRange(30, 90)
        : junk.id === 'tin'
          ? rng.realInRange(10, 40)
          : junk.id === 'watch'
            ? rng.realInRange(8, 18)
            : rng.realInRange(2, 12)
    return base + bump
  }

  junkRarity(junk) {
    // Junk rarity is simpler and mostly low-tier.
    if (junk.id === 'watch') return { name: 'Rare', color: '#caa33a', multiplier: 1.1 }
    if (junk.id === 'horseshoe') return { name: 'Uncommon', color: '#b8b19a', multiplier: 1.0 }
    if (junk.id === 'cap') return { name: 'Uncommon', color: '#b8b19a', multiplier: 1.0 }
    return { name: 'Common', color: '#9b947f', multiplier: 1.0 }
  }

  junkValue(weightGrams, rarity) {
    const base = 1
    const per10g = 1
    const v = base + Math.floor(weightGrams / 10) * per10g
    return Math.min(9, Math.round(v * (rarity.multiplier || 1)))
  }

  rollNuggetWeightGrams(rng) {
    const rush = this._goldRush ? GOLD_RUSH_WEIGHT_CHANCE_MUL : 1
    const ep0 = this.worldGen?.epicChanceMul ?? 1
    const lg0 = this.worldGen?.legendaryChanceMul ?? 1
    const ep = ep0 * rush
    const lg = lg0 * rush

    const u0 = Phaser.Math.Clamp(rng.frac(), 1e-12, 1 - 1e-12)
    let grams = -Math.log(1 - u0) * 0.52

    if (rng.frac() < 0.064) grams += rng.realInRange(0.35, 6.5)

    // Log-uniform heavy veins: medium masses uncommon, huge masses exponentially rare (no hard cap).
    const pMedRaw = 0.016 * ep
    const pMed = this._goldRush ? pMedRaw : Math.min(pMedRaw, 0.2)
    if (rng.frac() < pMed) {
      grams += Math.exp(rng.realInRange(Math.log(3.2), Math.log(240)))
    }

    // Colossal / mythic tail — intentionally rarer than legacy lump odds so random legendaries stay scarce
    // beyond the single guaranteed legendary nugget per map.
    const pLegRaw = 0.00038 * lg
    const pLeg = this._goldRush ? pLegRaw : Math.min(pLegRaw, 0.042)
    if (rng.frac() < pLeg) {
      grams += Math.exp(rng.realInRange(Math.log(14), Math.log(16000)))
    }

    const bonusPRaw = this._goldRush ? 0.0034 * ep0 * rush : 0.0034 * Math.min(1.12, ep0) * rush
    const bonusP = this._goldRush ? bonusPRaw : Math.min(0.065, bonusPRaw)
    if (grams < 900 && rng.frac() < bonusP) {
      grams += Math.exp(rng.realInRange(Math.log(1.6), Math.log(520)))
    }

    return Math.max(0.02, grams)
  }

  rarityFromWeight(weightGrams) {
    if (weightGrams >= 30) return { name: 'Legendary', color: '#ffe08a', multiplier: 1.6 }
    if (weightGrams >= 10) return { name: 'Epic', color: '#ffd26a', multiplier: 1.35 }
    if (weightGrams >= 4) return { name: 'Rare', color: '#f0c14b', multiplier: 1.2 }
    if (weightGrams >= 1.2) return { name: 'Uncommon', color: '#d9d2b6', multiplier: 1.05 }
    return { name: 'Common', color: '#b8b19a', multiplier: 1.0 }
  }

  nuggetNameFrom(found) {
    // Simple deterministic-ish name from location + rarity (no extra state needed).
    const adjectives = {
      Common: ['Dusty', 'Dull', 'Quiet', 'Small'],
      Uncommon: ['Warm', 'Bright', 'Lucky', 'Clean'],
      Rare: ['Gleaming', 'Fine', 'Sharp', 'Golden'],
      Epic: ['Radiant', 'Ancient', 'Royal', 'Sunlit'],
      Legendary: ['Mythic', 'Sovereign', 'Starborn', 'Eternal']
    }

    const nouns = ['Nugget', 'Flake', 'Chunk', 'Lump', 'Shard', 'Prize']

    const seed = `${found.x.toFixed(1)}:${found.y.toFixed(1)}:${found.rarity.name}`
    const rng = new Phaser.Math.RandomDataGenerator([seed])
    const adjList = adjectives[found.rarity.name] || adjectives.Common
    const adj = adjList[rng.integerInRange(0, adjList.length - 1)]
    const noun = nouns[rng.integerInRange(0, nouns.length - 1)]

    // Extra flair for rare finds
    if (found.rarity.name === 'Epic' || found.rarity.name === 'Legendary') {
      const epithets = ['of Red Dust', 'of Dry River', 'of Sun and Silt', 'from the Deep Cut', 'of the Old Drift']
      const prefix = found.rarity.name === 'Legendary' ? 'The ' : ''
      return `${prefix}${adj} ${noun} ${epithets[rng.integerInRange(0, epithets.length - 1)]}`
    }

    // Tiny extra flair for big nuggets
    if (found.weightGrams >= 10 && rng.frac() < 0.5) {
      const tags = ['of the Creek', 'from the Flats', 'of Old Soil', 'of the Ridge']
      return `${adj} ${noun} ${tags[rng.integerInRange(0, tags.length - 1)]}`
    }

    return `${adj} ${noun}`
  }

  valueFromWeight(weightGrams, rarity) {
    // Simple arcade-y value (not real gold pricing)
    const basePerGram = 12
    return Math.round(weightGrams * basePerGram * rarity.multiplier)
  }

  formatGrams(g) {
    if (!Number.isFinite(g) || g < 0) return '0g'
    if (g > 1000) {
      const kg = g / 1000
      if (kg >= 100) return `${kg.toFixed(0)}kg`
      if (kg >= 10) return `${kg.toFixed(1)}kg`
      return `${kg.toFixed(2)}kg`
    }
    if (g >= 100) return `${g.toFixed(0)}g`
    if (g >= 10) return `${g.toFixed(1)}g`
    if (g >= 1) return `${g.toFixed(2)}g`
    return `${g.toFixed(3)}g`
  }

  updateLeaderboardUI() {
    if (this.foundGold.length === 0) {
      this.hudSet('leaderboard', 'Top Nuggets\n—')
      return
    }

    const top = [...this.foundGold].sort((a, b) => b.weightGrams - a.weightGrams).slice(0, 5)

    const lines = ['Top Nuggets']
    for (let i = 0; i < top.length; i++) {
      const n = top[i]
      lines.push(`${i + 1}. ${this.formatGrams(n.weightGrams)} • ${n.rarity.name}`)
    }
    this.hudSet('leaderboard', lines.join('\n'))
  }

  buriedSignalMass(n) {
    const w = n.weightGrams || 0
    const m = n.rarity?.multiplier ?? 1
    return w * m
  }

  nearestBuriedTargetInfo(px, py) {
    let best = {
      distance: Infinity,
      horiz: Infinity,
      depthRemaining: 0,
      mass: 0,
      sameTile: false
    }

    const pt = this.getTileAt(px, py)

    for (const n of this.targets) {
      if (n.revealed) continue
      const { tx, ty } = this.getTileAt(n.x, n.y)
      const dug = this.getDepthAtTile(tx, ty)
      const remaining = Math.max(0, (n.depth || 1) - dug)

      const dx = n.x - px
      const dy = n.y - py
      const horiz = Math.sqrt(dx * dx + dy * dy)
      const dz = remaining * this.dig.depthScalePx
      const d = Math.sqrt(horiz * horiz + dz * dz)
      if (d >= best.distance) continue

      const sameTile = pt.tx === tx && pt.ty === ty
      best = {
        distance: d,
        horiz,
        depthRemaining: remaining,
        mass: this.buriedSignalMass(n),
        sameTile
      }
    }
    return best
  }

  effectiveBuriedDistance(info) {
    if (!info || !Number.isFinite(info.distance)) return Infinity
    const { distance, horiz, depthRemaining, sameTile } = info
    const maxD = this.dig.maxDepth
    const depthFrac = Phaser.Math.Clamp(depthRemaining / maxD, 0, 1)
    // On the correct tile, tighten the effective distance as you dig down (meter climbs per layer).
    const tileTighten = sameTile ? Phaser.Math.Linear(0.58, 1, depthFrac) : 1
    // When horizontally aligned with the stack, weight the vertical component a bit more (3D already includes dz).
    const ts = this.dig.tileSize * 0.52
    const align = Phaser.Math.Clamp(1 - horiz / ts, 0, 1)
    const depthBias = 1 + 0.5 * align * align
    return (distance * tileTighten) / depthBias
  }

  detectorValueFromEffectiveDistance(effDist) {
    const maxRange = 960
    if (!Number.isFinite(effDist)) return 0
    const t = Phaser.Math.Clamp(1 - effDist / maxRange, 0, 1)
    const eased = Math.pow(t, 1.55)
    return Math.round(eased * 100)
  }

  buriedDetectorLocked(info) {
    if (!info || !Number.isFinite(info.distance)) return false
    const tight = info.distance < 92
    const stack =
      info.sameTile && info.depthRemaining <= 2 && info.depthRemaining > 0 && info.horiz < this.dig.tileSize * 0.42
    return tight || stack
  }

  signalLabelFromBuried(info, effDist, detectorVal, locked) {
    if (!info || !Number.isFinite(effDist)) return 'No signal'
    if (locked) return 'Lock steady — dig'
    if (effDist > 560) return 'Signal weak'
    if (effDist > 380) return 'Ground murmur'
    if (effDist > 240) return 'Return building'
    if (effDist > 130) return 'Signal strong'
    if (effDist > 72 || detectorVal >= 78) return 'Dense pattern'
    return 'Dig now'
  }

  tryDig() {
    const px = this.player.x
    const py = this.player.y
    // Dig affects the current tile only (layered excavation)
    const { tx, ty } = this.getTileAt(px, py)
    const current = this.getDepthAtTile(tx, ty)
    // Soil is 1..maxDepth. Stratum hardClayDepth is impenetrable — no deeper storage.
    if (current >= this.dig.maxDepth) {
      this.handleHardClayStrike()
      return
    }

    const next = Math.min(this.dig.maxDepth, current + 1)
    this.setDepthAtTile(tx, ty, next)
    // Recompute detector immediately so each layer feels responsive (not 200ms stale).
    this.nextDetectorUpdateAtMs = 0

    // Tactile feedback (cheap, one-shot)
    this.digSound()
    if (this.dirtParticles) {
      const ts = this.dig.tileSize
      this._digParticleTint = this.digParticleTintForDepth(next)
      this.dirtParticles.emitParticleAt(tx * ts + ts / 2, ty * ts + ts / 2, 6)
    }

    // Only reveal something if we've dug deep enough at its tile.
    // Signals remain ambiguous: many tiles will be empty or wrong depth.
    const digRadius = this.dig.tileSize * 0.58
    let found = null
    let best = Infinity
    for (const n of this.targets) {
      if (n.revealed) continue
      const dxy = Phaser.Math.Distance.Between(px, py, n.x, n.y)
      if (dxy > digRadius) continue

      const nt = this.getTileAt(n.x, n.y)
      if (nt.tx !== tx || nt.ty !== ty) continue

      const depthHere = this.getDepthAtTile(tx, ty)
      if (depthHere < (n.depth || 1)) continue

      if (dxy < best) {
        best = dxy
        found = n
      }
    }

    if (!found) return

    this.suppressDetectorBeeps()

    found.revealed = true
    found.node.setVisible(true)
    found.ring.setVisible(true)

    if (found.type === 'gold') {
      const nuggetName = this.nuggetNameFrom(found)
      found.displayName = nuggetName
      found.iconDataUrl = this.makeGoldIconDataUrl(found)
      this.foundGold.push(found)
      this.updateLeaderboardUI()

      const rareShake =
        found.rarity.name === 'Rare' || found.rarity.name === 'Epic' || found.rarity.name === 'Legendary'
      const w = found.weightGrams || 0
      if (w >= 155) {
        this.cameras.main.shake(220, 0.012)
      } else if (w >= 78) {
        this.cameras.main.shake(175, 0.0085)
      } else if (rareShake) {
        const intensity =
          found.rarity.name === 'Legendary' ? 0.010 : found.rarity.name === 'Epic' ? 0.007 : 0.005
        this.cameras.main.shake(140, intensity)
      }

      this.openEncounter(found, nuggetName)
    } else {
      found.displayName = found.junk.name
      found.iconDataUrl = this.makeJunkIconDataUrl(found)
      this.foundJunk.push(found)
      this.openEncounter(found, found.displayName)
    }

    this.sessionFindsLog.push(found)
    this.refreshFindsHud()

    if (this.bagOpen) this.renderBag()
    this.refreshGoldLeftHud()
    if (!this.encounterOpen) this.releaseDetectorBeeps()
    this.syncDebugGoldOverlay()
  }

  /** Dev-only: remove buried-gold debug markers (does not touch gameplay state). */
  clearDebugGoldOverlay() {
    if (!this.targets) return
    for (const t of this.targets) {
      const d = t._debugGoldDot
      if (d && d.scene) {
        d.destroy()
        t._debugGoldDot = undefined
      }
    }
  }

  /** Bright fill for dev gold dots (Common/Uncommon/Rare = pink, Epic = purple, Legendary = blue). */
  debugGoldOverlayFill(rarityName) {
    const n = rarityName || 'Common'
    if (n === 'Legendary') return 0x1fb6ff
    if (n === 'Epic') return 0xc94dff
    return 0xff2d8a
  }

  /** Dev-only: coloured dots for buried gold when “Show Gold” is on. O(targets) on demand, not per frame. */
  syncDebugGoldOverlay() {
    if (!this.targets) return
    if (!this._showDebugGold) {
      this.clearDebugGoldOverlay()
      return
    }
    const stroke = 0xffffff
    for (const t of this.targets) {
      if (t.type === 'gold' && !t.revealed) {
        const fill = this.debugGoldOverlayFill(t.rarity?.name)
        if (!t._debugGoldDot) {
          t._debugGoldDot = this.add
            .circle(t.x, t.y, 6, fill, 1)
            .setStrokeStyle(2, stroke, 0.92)
            .setDepth(DEPTH_DEBUG_HIDDEN_GOLD)
        } else {
          t._debugGoldDot.setFillStyle(fill, 1)
          t._debugGoldDot.setStrokeStyle(2, stroke, 0.92)
          t._debugGoldDot.setPosition(t.x, t.y)
        }
      } else if (t._debugGoldDot) {
        t._debugGoldDot.destroy()
        t._debugGoldDot = undefined
      }
    }
  }

  update() {
    if (!this.player?.body) return

    try {
    // Enable the Continue button once the linger delay passes
    if (this.encounterOpen && this.encounter?.close) {
      if (this.canDismissEncounter()) this.encounter.close.disabled = false
    }
    const body = this.player.body
    const speed = 260

    let vx = 0
    let vy = 0

    const k = this.keys
    if (k?.A?.isDown) vx -= 1
    if (k?.D?.isDown) vx += 1
    if (k?.W?.isDown) vy -= 1
    if (k?.S?.isDown) vy += 1

    // Normalize diagonal movement so it's not faster
    if (vx !== 0 && vy !== 0) {
      const inv = 1 / Math.sqrt(2)
      vx *= inv
      vy *= inv
    }

    // Freeze everything while any overlay is open
    if (this.encounterOpen || this.bagOpen) {
      body.setVelocity(0, 0)
    } else if (this.time.now < this.movementPausedUntilMs) {
      body.setVelocity(0, 0)
    } else {
      body.setVelocity(vx * speed, vy * speed)
    }

    const wildlifeDt = Math.min(this.game.loop.delta / 1000, 0.05)
    this.updateWildlife(wildlifeDt)

    // Buried-target detector (gold + junk); refresh faster when the return is hot.
    if (!this.encounterOpen && !this.bagOpen && this.time.now >= this.nextDetectorUpdateAtMs) {
      const buried = this.nearestBuriedTargetInfo(this.player.x, this.player.y)
      const eff = this.effectiveBuriedDistance(buried)
      const detector = this.detectorValueFromEffectiveDistance(eff)
      const locked = this.buriedDetectorLocked(buried)

      this.cachedNearest = buried.distance
      this.cachedEffectiveDist = eff
      this.cachedDetector = detector
      this.cachedDetectorLocked = locked
      this.cachedBuriedMass = buried.mass
      this.cachedDepthRemaining = buried.depthRemaining
      this.cachedSameTileAsNearest = buried.sameTile
      this.cachedSignal = this.signalLabelFromBuried(buried, eff, detector, locked)

      const maxRange = 880
      this.cachedCloseness = Phaser.Math.Clamp(1 - eff / maxRange, 0, 1)

      this.hudSet('signal', this.cachedSignal)

      if (this.detectorReadout) this.detectorReadout.setText(String(detector))

      const fastRefresh = detector >= 52 || locked || (buried.sameTile && buried.depthRemaining <= 4)
      this.nextDetectorUpdateAtMs = this.time.now + (fastRefresh ? 90 : 200)
    }

    // Subtle pulse when close (world readout alpha)
    const detRead = this.detectorReadout
    if (detRead) {
      const pulse = this.cachedDetectorLocked || this.cachedDetector >= 72
      if (pulse) {
        const rate = this.cachedDetectorLocked ? 0.022 : 0.014
        const t = this.time.now * rate
        const a = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(t))
        detRead.setAlpha(a)
      } else if (this.cachedDetector >= 48) {
        const t = this.time.now * 0.011
        const a = 0.88 + 0.12 * (0.5 + 0.5 * Math.sin(t))
        detRead.setAlpha(a)
      } else {
        detRead.setAlpha(1)
      }
    }

    // Keep detector number solid black (no color flashing)
    if (detRead) detRead.setColor('#000000')

    // Space release: clear “must release Space” after overlays.
    if (this.digKey && Phaser.Input.Keyboard.JustUp(this.digKey)) {
      if (this._digHoldNeedsClear) this._digHoldNeedsClear = false
    }

    // Hold Space to dig at a fixed interval (first layer on key-down is immediate). Stops when
    // encounter/bag opens, at bedrock (tryDig), or when Space is released. After closing an
    // overlay while Space is still held, ignore digs until Space is released once.
    if (!this.encounterOpen && !this.bagOpen && this.digKey?.isDown && !this._digHoldNeedsClear) {
      const now = this.time.now
      const interval = this.dig.holdDigIntervalMs
      const immediate = Phaser.Input.Keyboard.JustDown(this.digKey)
      if (immediate || now - this._lastHoldDigAtMs >= interval) {
        this._lastHoldDigAtMs = now
        this.tryDig()
      }
    }

    // Beep rate + pitch from effective distance, depth progress, and buried “mass” (gold or junk — stays ambiguous).
    if (!this.encounterOpen && !this.bagOpen && Number.isFinite(this.cachedEffectiveDist)) {
      const closeness = this.cachedCloseness
      const locked = this.cachedDetectorLocked
      const mass = this.cachedBuriedMass || 0
      const massNorm = Phaser.Math.Clamp(Math.log1p(mass) / Math.log1p(95), 0, 1)

      const vertPush =
        this.cachedSameTileAsNearest && this.cachedDepthRemaining > 0
          ? (1 - this.cachedDepthRemaining / this.dig.maxDepth) * 0.38
          : 0
      const intensity = Phaser.Math.Clamp(closeness * 1.05 + vertPush, 0, 1)
      const massDrive = massNorm * Phaser.Math.Clamp(intensity * 1.25, 0, 1)

      const exp = locked ? 2.15 : 1.72
      const curve = Math.pow(intensity, exp)
      let intervalMs = Phaser.Math.Linear(980, locked ? 48 : 68, curve)
      intervalMs *= Phaser.Math.Linear(1, 0.58, massDrive)
      if (locked) intervalMs *= 0.82

      const closeBoost = Phaser.Math.Clamp((intensity - 0.62) / 0.38, 0, 1)
      const massPitch = massDrive * (locked ? 95 : 72)
      let freq = Phaser.Math.Linear(380, 560, intensity) + closeBoost * 140 + massPitch

      if (this.time.now >= this.nextBeepAtMs) {
        if (locked) {
          this.detectorBeepPhase = (this.detectorBeepPhase + 1) % 3
          const ping = this.detectorBeepPhase === 0
          const dur = ping ? 34 : 44
          freq += ping ? 95 : -25
          this.beep(freq, dur)
          this.lastBeepAtMs = this.time.now
          const gap = ping ? Math.min(intervalMs * 0.28, 95) : intervalMs
          this.nextBeepAtMs = this.time.now + gap
        } else {
          this.beep(freq, 52)
          this.lastBeepAtMs = this.time.now
          this.nextBeepAtMs = this.time.now + intervalMs
        }
      }
    }

    // FPS counter update (4Hz)
    if (this.time.now >= this.nextFpsUpdateAtMs) {
      const fps = this.game.loop.actualFps
      this.hudSet('fps', `FPS: ${Math.round(fps)}`)
      this.nextFpsUpdateAtMs = this.time.now + 250
    }

    // Encounter dismiss when linger finished: Enter or Space (dig key is Space in-world).
    if (this.encounterOpen && this.canDismissEncounter()) {
      const enterDown = this.keyEnter && Phaser.Input.Keyboard.JustDown(this.keyEnter)
      const spaceDown = this.digKey && Phaser.Input.Keyboard.JustDown(this.digKey)
      if (enterDown || spaceDown) {
        this.closeEncounter()
        return
      }
    }

    // Bag hotkey
    if (this.keyB && Phaser.Input.Keyboard.JustDown(this.keyB)) {
      this.toggleBag()
      return
    }
    if (this.keyEsc && Phaser.Input.Keyboard.JustDown(this.keyEsc)) {
      if (this.encounterOpen) this.closeEncounter()
      else if (this.bagOpen) this.closeBag()
      return
    }
    } finally {
      this.syncDetectorReadoutPosition()
      this.syncDepthObjects()
    }
  }
}

const viewW = () => Math.max(1, Math.floor(window.innerWidth))
const viewH = () => Math.max(1, Math.floor(window.innerHeight))

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: '#FFDE91', // ground
  callbacks: {
    postBoot(game) {
      game.scale.refresh()
    }
  },
  resolution: 1,
  render: {
    pixelArt: true,
    antialias: false,
    roundPixels: true
  },
  physics: {
    default: 'arcade',
    arcade: {
      debug: false
    }
  },
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.NO_CENTER,
    expandParent: true,
    width: viewW(),
    height: viewH()
  },
  scene: MainScene
})
