import Phaser from 'phaser'

// Remove all default margins so the canvas can fill nicely.
document.body.style.margin = '0'
document.body.style.background = '#1f2418' // dark earthy fallback behind the canvas

class MainScene extends Phaser.Scene {
  create() {
    // Large world size (in pixels)
    const worldWidth = 9000
    const worldHeight = 7000

    // Physics + camera bounds match the world
    this.physics.world.setBounds(0, 0, worldWidth, worldHeight)
    this.cameras.main.setBounds(0, 0, worldWidth, worldHeight)

    // Biggest performance issue (before this refactor):
    // We were drawing tens of thousands of shapes using Phaser Graphics (terrain speckles, props, creek lines).
    // Graphics keeps all those primitives and re-renders them every frame, which tanks FPS.
    // Fix: bake the whole terrain/decor into a small grid of static background images (tile textures).

    // Dry creeks (gold tends to be near these)
    this.creeks = this.generateCreeks(worldWidth, worldHeight, 4)

    // Pre-generate prop placements once (we'll draw them into the baked background)
    const props = this.generatePropsData(worldWidth, worldHeight, this.creeks)

    // Bake the entire world background into tile textures (few images, very cheap to render)
    this.buildBakedBackground(worldWidth, worldHeight, this.creeks, props)

    // Hidden gold nodes (player cannot see them until revealed)
    this.goldNodes = this.spawnHiddenGoldNodes(worldWidth, worldHeight, 20, this.creeks)
    this.foundNuggets = []

    // Small square player
    const playerSize = 20
    this.player = this.add.rectangle(200, 200, playerSize, playerSize, 0xd9d2b6)
    this.physics.add.existing(this.player)
    this.player.body.setCollideWorldBounds(true)

    // Brief movement lock after successful digs (game feel)
    this.movementPausedUntilMs = 0

    // WASD movement
    this.keys = this.input.keyboard.addKeys('W,A,S,D')
    this.digKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE)

    // Smooth camera follow
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12)

    // Optional: zoom out a touch so movement feels nicer
    this.cameras.main.setZoom(0.92)

    // HTML HUD overlay (above the canvas)
    // We use regular HTML for crisp text and keep Phaser text only for in-world popups.
    this.hud = {
      detector: document.getElementById('hud-detector'),
      signal: document.getElementById('hud-signal'),
      help: document.getElementById('hud-help'),
      leaderboard: document.getElementById('hud-leaderboard'),
      fps: document.getElementById('hud-fps')
    }

    // Simple procedural beep (no external audio files)
    this.nextBeepAtMs = 0
    this.lastBeepAtMs = -Infinity
    this.audioCtx = null
    this.audioEnabled = false
    this.armAudioOnFirstGesture()

    // Detector calculations can be expensive; cache and update at 5Hz (every 200ms).
    this.cachedNearest = Infinity
    this.cachedDetector = 0
    this.cachedSignal = 'No signal'
    this.cachedCloseness = 0
    this.nextDetectorUpdateAtMs = 0

    // FPS counter update timing (HTML)
    this.nextFpsUpdateAtMs = 0

    // Initialize HUD once
    this.hudSet('detector', '0')
    this.hudSet('signal', 'Signal weak')
    this.hudSet('help', 'WASD move • Space dig')
    this.hudSet('leaderboard', 'Top Nuggets\n—')
    this.hudSet('fps', 'FPS: --')
  }

  hudSet(key, value) {
    const el = this.hud?.[key]
    if (el) el.textContent = value
  }

  armAudioOnFirstGesture() {
    const enable = () => {
      if (this.audioEnabled) return
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      this.audioCtx = new Ctx()
      this.audioEnabled = true
    }

    // Browsers require a user gesture before audio can play.
    this.input.once('pointerdown', enable)
    this.input.keyboard.once('keydown', enable)
  }

  beep(frequencyHz, durationMs = 55) {
    if (!this.audioEnabled || !this.audioCtx) return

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

  buildBakedBackground(worldWidth, worldHeight, creeks, props) {
    const tileSize = 1024
    const cols = Math.ceil(worldWidth / tileSize)
    const rows = Math.ceil(worldHeight / tileSize)

    // One group for all tiles (static by nature; nothing updates per frame)
    this.backgroundTiles = this.add.group()

    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const x0 = tx * tileSize
        const y0 = ty * tileSize
        const w = Math.min(tileSize, worldWidth - x0)
        const h = Math.min(tileSize, worldHeight - y0)

        const key = `bg_${tx}_${ty}`
        this.textures.addCanvas(key, this.renderBackgroundTileToCanvas(key, x0, y0, w, h, creeks, props))

        const img = this.add.image(x0, y0, key).setOrigin(0, 0)
        img.setDepth(-1000)
        this.backgroundTiles.add(img)
      }
    }
  }

  renderBackgroundTileToCanvas(key, x0, y0, w, h, creeks, props) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { alpha: false })

    // Seed per tile so results are deterministic but varied
    const rng = new Phaser.Math.RandomDataGenerator([`prospector-bg:${x0},${y0}`])

    // Base fill (dark earthy)
    ctx.fillStyle = '#1f2418'
    ctx.fillRect(0, 0, w, h)

    // Broad biome washes (few big soft rectangles)
    const biomeColors = ['#242a1b', '#2a2f1d', '#2c2a1f']
    for (let i = 0; i < 10; i++) {
      const c = biomeColors[rng.integerInRange(0, biomeColors.length - 1)]
      const rw = rng.realInRange(280, 980)
      const rh = rng.realInRange(260, 900)
      const rx = rng.realInRange(-rw * 0.2, w + rw * 0.2)
      const ry = rng.realInRange(-rh * 0.2, h + rh * 0.2)
      ctx.globalAlpha = rng.realInRange(0.06, 0.12)
      ctx.fillStyle = c
      this.fillRoundedRectCanvas(ctx, rx - rw / 2, ry - rh / 2, rw, rh, rng.realInRange(30, 90))
    }

    // Faint shadows (subtle terrain lumps)
    ctx.globalAlpha = 0.10
    ctx.fillStyle = '#12150d'
    for (let i = 0; i < 26; i++) {
      const rw = rng.realInRange(50, 220)
      const rh = rng.realInRange(40, 180)
      const rx = rng.realInRange(0, w)
      const ry = rng.realInRange(0, h)
      this.fillRoundedRectCanvas(ctx, rx - rw / 2, ry - rh / 2, rw, rh, rng.realInRange(10, 30))
    }

    // Creek strokes (only segments intersecting this tile)
    ctx.globalAlpha = 0.22
    ctx.strokeStyle = '#1a1d12'
    ctx.lineWidth = 10
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    this.strokeCreeksOnTile(ctx, creeks, x0, y0, w, h)

    ctx.globalAlpha = 0.10
    ctx.strokeStyle = '#6b6046'
    ctx.lineWidth = 4
    this.strokeCreeksOnTile(ctx, creeks, x0, y0, w, h)

    // Speckles (texture) — limited per tile to avoid massive CPU during bake
    const speckleColors = ['#303625', '#262b1d', '#3a402d', '#2a2f20', '#332f23']
    ctx.globalAlpha = 1
    for (let i = 0; i < 2400; i++) {
      const x = rng.realInRange(0, w)
      const y = rng.realInRange(0, h)
      const c = speckleColors[rng.integerInRange(0, speckleColors.length - 1)]
      const a = rng.realInRange(0.03, 0.10)
      const r = rng.realInRange(0.6, 1.8)
      ctx.globalAlpha = a
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    // Props baked into background (no GameObjects)
    this.drawPropsOnTile(ctx, props, x0, y0, w, h)

    ctx.globalAlpha = 1
    return canvas
  }

  fillRoundedRectCanvas(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2))
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.arcTo(x + w, y, x + w, y + h, rr)
    ctx.arcTo(x + w, y + h, x, y + h, rr)
    ctx.arcTo(x, y + h, x, y, rr)
    ctx.arcTo(x, y, x + w, y, rr)
    ctx.closePath()
    ctx.fill()
  }

  strokeCreeksOnTile(ctx, creeks, x0, y0, w, h) {
    // Simple bounding-box reject to avoid doing work for far segments
    const pad = 40
    const minX = x0 - pad
    const minY = y0 - pad
    const maxX = x0 + w + pad
    const maxY = y0 + h + pad

    for (const creek of creeks) {
      for (let i = 1; i < creek.length; i++) {
        const a = creek[i - 1]
        const b = creek[i]
        const segMinX = Math.min(a.x, b.x)
        const segMaxX = Math.max(a.x, b.x)
        const segMinY = Math.min(a.y, b.y)
        const segMaxY = Math.max(a.y, b.y)
        if (segMaxX < minX || segMinX > maxX || segMaxY < minY || segMinY > maxY) continue

        ctx.beginPath()
        ctx.moveTo(a.x - x0, a.y - y0)
        ctx.lineTo(b.x - x0, b.y - y0)
        ctx.stroke()
      }
    }
  }

  generatePropsData(worldWidth, worldHeight, creeks) {
    const rng = new Phaser.Math.RandomDataGenerator(['prospector-props'])
    const props = { trees: [], rocks: [], debris: [] }

    for (let i = 0; i < 420; i++) {
      const x = rng.realInRange(40, worldWidth - 40)
      const y = rng.realInRange(40, worldHeight - 40)
      const creekDist = this.distanceToCreeks(x, y, creeks)
      if (creekDist < 70 && rng.frac() < 0.7) continue
      if (rng.frac() < 0.5) props.trees.push({ x, y, canopy: rng.realInRange(8, 14), trunkH: rng.realInRange(14, 24) })
    }

    for (let i = 0; i < 520; i++) {
      const x = rng.realInRange(40, worldWidth - 40)
      const y = rng.realInRange(40, worldHeight - 40)
      props.rocks.push({ x, y, r: rng.realInRange(2, 6), a: rng.realInRange(0.18, 0.35) })
    }

    for (let i = 0; i < 110; i++) {
      const x = rng.realInRange(80, worldWidth - 80)
      const y = rng.realInRange(80, worldHeight - 80)
      const creekDist = this.distanceToCreeks(x, y, creeks)
      if (creekDist > 160) continue
      if (rng.frac() < 0.5) {
        props.debris.push({ kind: 'plank', x, y, w: rng.realInRange(14, 34), h: rng.realInRange(2, 4) })
      } else {
        props.debris.push({ kind: 'crate', x, y, s: rng.realInRange(10, 18) })
      }
    }

    return props
  }

  drawPropsOnTile(ctx, props, x0, y0, w, h) {
    // Trees
    ctx.save()
    for (const t of props.trees) {
      const x = t.x - x0
      const y = t.y - y0
      if (x < -30 || y < -40 || x > w + 30 || y > h + 30) continue

      ctx.globalAlpha = 0.5
      ctx.fillStyle = '#3a2f22'
      ctx.fillRect(x - 1, y + 3, 2, t.trunkH)
      ctx.globalAlpha = 0.7
      ctx.fillStyle = '#2f3a26'
      ctx.beginPath()
      ctx.arc(x, y, t.canopy, 0, Math.PI * 2)
      ctx.fill()
    }

    // Rocks
    for (const r of props.rocks) {
      const x = r.x - x0
      const y = r.y - y0
      if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue

      ctx.globalAlpha = r.a
      ctx.fillStyle = '#3a3f31'
      ctx.beginPath()
      ctx.arc(x, y, r.r, 0, Math.PI * 2)
      ctx.fill()
    }

    // Debris
    ctx.globalAlpha = 0.22
    ctx.fillStyle = '#6b6046'
    ctx.strokeStyle = '#6b6046'
    ctx.lineWidth = 2
    for (const d of props.debris) {
      const x = d.x - x0
      const y = d.y - y0
      if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue

      if (d.kind === 'plank') {
        ctx.fillRect(x - d.w / 2, y - d.h / 2, d.w, d.h)
      } else {
        ctx.strokeRect(x - d.s / 2, y - d.s / 2, d.s, d.s)
      }
    }
    ctx.restore()
  }

  generateCreeks(worldWidth, worldHeight, count) {
    const rng = new Phaser.Math.RandomDataGenerator(['prospector-creeks'])
    const creeks = []

    for (let i = 0; i < count; i++) {
      // Start somewhere near the left edge and meander to the right
      let x = rng.realInRange(0, worldWidth * 0.15)
      let y = rng.realInRange(worldHeight * 0.12, worldHeight * 0.88)
      const points = [{ x, y }]

      const steps = 18
      for (let s = 0; s < steps; s++) {
        x += rng.realInRange(worldWidth / steps * 0.75, worldWidth / steps * 1.05)
        y += rng.realInRange(-220, 220)
        y = Phaser.Math.Clamp(y, 120, worldHeight - 120)
        points.push({ x: Phaser.Math.Clamp(x, 0, worldWidth), y })
      }

      creeks.push(points)
    }

    return creeks
  }

  distanceToCreeks(x, y, creeks) {
    let best = Infinity
    for (const creek of creeks) {
      for (let i = 1; i < creek.length; i++) {
        const a = creek[i - 1]
        const b = creek[i]
        const d = this.distancePointToSegment(x, y, a.x, a.y, b.x, b.y)
        if (d < best) best = d
      }
    }
    return best
  }

  distancePointToSegment(px, py, ax, ay, bx, by) {
    const abx = bx - ax
    const aby = by - ay
    const apx = px - ax
    const apy = py - ay
    const abLen2 = abx * abx + aby * aby
    const t = abLen2 === 0 ? 0 : Phaser.Math.Clamp((apx * abx + apy * aby) / abLen2, 0, 1)
    const cx = ax + abx * t
    const cy = ay + aby * t
    return Phaser.Math.Distance.Between(px, py, cx, cy)
  }

  spawnHiddenGoldNodes(worldWidth, worldHeight, count, creeks) {
    const rng = new Phaser.Math.RandomDataGenerator(['prospector-gold'])
    const nodes = []

    // Keep nodes away from the very edges (feels nicer to discover)
    const margin = 80

    for (let i = 0; i < count; i++) {
      // Bias spawns towards creeks (dry creek gold vibes)
      let x = 0
      let y = 0
      for (let tries = 0; tries < 60; tries++) {
        x = rng.realInRange(margin, worldWidth - margin)
        y = rng.realInRange(margin, worldHeight - margin)
        const d = this.distanceToCreeks(x, y, creeks)
        const p = Phaser.Math.Clamp(1 - d / 320, 0, 1)
        if (rng.frac() < 0.15 + p * 0.85) break
      }

      const weightGrams = this.rollNuggetWeightGrams(rng)
      const rarity = this.rarityFromWeight(weightGrams)
      const value = this.valueFromWeight(weightGrams, rarity)

      // Create the node game object now, but keep it invisible until found
      const node = this.add.circle(x, y, 8, 0xcaa33a, 1).setVisible(false)
      const ring = this.add.circle(x, y, 14).setStrokeStyle(2, 0xffe08a, 0.85).setVisible(false)

      nodes.push({
        x,
        y,
        weightGrams,
        rarity,
        value,
        revealed: false,
        node,
        ring
      })
    }

    return nodes
  }

  rollNuggetWeightGrams(rng) {
    // Heavily skewed towards tiny nuggets, with rare heavy outliers.
    // Most results land under ~1g, sometimes 1-5g, rarely 10g+.
    const u = rng.frac()
    const base = -Math.log(1 - u) // exponential(1)
    const grams = base * 0.55

    // Ultra-rare bonus "lumps"
    if (rng.frac() < 0.06) return grams + rng.realInRange(1.5, 6) // rare bump
    if (rng.frac() < 0.015) return grams + rng.realInRange(8, 25) // very rare
    if (rng.frac() < 0.003) return grams + rng.realInRange(30, 80) // legendary

    return grams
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

    const nouns = ['Nugget', 'Flake', 'Chunk', 'Lump', 'Shard']

    const seed = `${found.x.toFixed(1)}:${found.y.toFixed(1)}:${found.rarity.name}`
    const rng = new Phaser.Math.RandomDataGenerator([seed])
    const adjList = adjectives[found.rarity.name] || adjectives.Common
    const adj = adjList[rng.integerInRange(0, adjList.length - 1)]
    const noun = nouns[rng.integerInRange(0, nouns.length - 1)]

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
    if (g >= 10) return `${g.toFixed(1)}g`
    if (g >= 1) return `${g.toFixed(2)}g`
    return `${g.toFixed(3)}g`
  }

  updateLeaderboardUI() {
    if (this.foundNuggets.length === 0) {
      this.hudSet('leaderboard', 'Top Nuggets\n—')
      return
    }

    const top = [...this.foundNuggets].sort((a, b) => b.weightGrams - a.weightGrams).slice(0, 5)

    const lines = ['Top Nuggets']
    for (let i = 0; i < top.length; i++) {
      const n = top[i]
      lines.push(`${i + 1}. ${this.formatGrams(n.weightGrams)} • ${n.rarity.name}`)
    }
    this.hudSet('leaderboard', lines.join('\n'))
  }

  nearestGoldDistance(x, y) {
    let best = Infinity
    for (const n of this.goldNodes) {
      if (n.revealed) continue
      const d = Phaser.Math.Distance.Between(x, y, n.x, n.y)
      if (d < best) best = d
    }
    return best
  }

  detectorValueFromDistance(distance) {
    // 0 (far) -> 100 (very close)
    const maxRange = 700
    if (!Number.isFinite(distance)) return 0
    const t = Phaser.Math.Clamp(1 - distance / maxRange, 0, 1)
    // Ease-in a bit so it stays quiet until you're genuinely close
    const eased = t * t
    return Math.round(eased * 100)
  }

  signalLabelFromDistance(distance) {
    if (!Number.isFinite(distance)) return 'No signal'
    if (distance <= 90) return 'Dig now'
    if (distance <= 260) return 'Signal strong'
    return 'Signal weak'
  }

  tryDig() {
    const px = this.player.x
    const py = this.player.y
    const digRadius = 70

    let found = null
    let best = Infinity

    for (const n of this.goldNodes) {
      if (n.revealed) continue
      const d = Phaser.Math.Distance.Between(px, py, n.x, n.y)
      if (d < best) {
        best = d
        found = n
      }
    }

    if (found && best <= digRadius) {
      found.revealed = true
      found.node.setVisible(true)
      found.ring.setVisible(true)

      this.foundNuggets.push(found)
      this.updateLeaderboardUI()

      // Pause movement briefly on a successful dig (feel)
      this.movementPausedUntilMs = Math.max(this.movementPausedUntilMs, this.time.now + 220)

      const nuggetName = this.nuggetNameFrom(found)

      // Satisfying reveal animation (cheap, happens rarely)
      found.node.setScale(0.6)
      found.ring.setScale(0.6)
      found.node.setAlpha(0.0)
      found.ring.setAlpha(0.0)

      this.tweens.add({
        targets: [found.node, found.ring],
        alpha: { from: 0, to: 1 },
        scale: { from: 0.6, to: 1.05 },
        duration: 260,
        ease: 'Sine.easeOut',
        yoyo: true
      })

      // Short shake for rare+ finds
      const rareShake = found.rarity.name === 'Rare' || found.rarity.name === 'Epic' || found.rarity.name === 'Legendary'
      if (rareShake) {
        const intensity = found.rarity.name === 'Legendary' ? 0.010 : found.rarity.name === 'Epic' ? 0.007 : 0.005
        this.cameras.main.shake(140, intensity)
      }

      // Global-style announcement for very large nuggets
      if (found.weightGrams >= 30) {
        // Keep announcement in HTML for crispness
        const hud = document.getElementById('hud')
        if (hud) {
          let banner = document.getElementById('hud-announce')
          if (!banner) {
            banner = document.createElement('div')
            banner.id = 'hud-announce'
            banner.style.position = 'fixed'
            banner.style.left = '50%'
            banner.style.top = '12%'
            banner.style.transform = 'translateX(-50%)'
            banner.style.pointerEvents = 'none'
            banner.style.textAlign = 'center'
            banner.style.fontFamily = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
            banner.style.fontSize = '22px'
            banner.style.lineHeight = '1.15'
            banner.style.color = '#ffe08a'
            banner.style.textShadow = '0 2px 0 rgba(0,0,0,0.35)'
            banner.style.opacity = '0'
            banner.style.transition = 'opacity 180ms ease'
            hud.appendChild(banner)
          }

          banner.textContent = `LEGENDARY STRIKE\n${nuggetName} • ${this.formatGrams(found.weightGrams)}`
          banner.style.whiteSpace = 'pre'
          banner.style.opacity = '1'
          clearTimeout(this.announceTimeout)
          this.announceTimeout = setTimeout(() => {
            banner.style.opacity = '0'
          }, 1400)
        }
      }

      // Nugget popup (screen-space)
      const label = `${nuggetName}\n${found.rarity.name} • ${this.formatGrams(found.weightGrams)} • $${found.value}`
      const popup = this.add
        .text(0, 0, label, {
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          fontSize: '18px',
          color: found.rarity.color,
          align: 'center'
        })
        .setScrollFactor(0)
        .setResolution(Math.min(2, window.devicePixelRatio || 1))

      popup.setPosition(this.scale.width / 2 - popup.width / 2, this.scale.height * 0.18)
      popup.setPosition(Math.round(popup.x), Math.round(popup.y))

      this.tweens.add({
        targets: popup,
        y: popup.y - 16,
        alpha: 0,
        duration: 900,
        ease: 'Sine.easeOut',
        onComplete: () => popup.destroy()
      })

    } else {
      // Quiet "dig" feedback without cluttering the screen
      const miss = this.add
        .text(0, 0, '…', {
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          fontSize: '22px',
          color: '#9b947f'
        })
        .setScrollFactor(0)
        .setResolution(Math.min(2, window.devicePixelRatio || 1))

      miss.setPosition(this.scale.width / 2 - miss.width / 2, this.scale.height * 0.18)
      miss.setPosition(Math.round(miss.x), Math.round(miss.y))
      this.tweens.add({
        targets: miss,
        alpha: 0,
        duration: 500,
        onComplete: () => miss.destroy()
      })
    }
  }

  update() {
    const body = this.player.body
    const speed = 260

    let vx = 0
    let vy = 0

    if (this.keys.A.isDown) vx -= 1
    if (this.keys.D.isDown) vx += 1
    if (this.keys.W.isDown) vy -= 1
    if (this.keys.S.isDown) vy += 1

    // Normalize diagonal movement so it's not faster
    if (vx !== 0 && vy !== 0) {
      const inv = 1 / Math.sqrt(2)
      vx *= inv
      vy *= inv
    }

    // Movement lock after successful dig
    if (this.time.now < this.movementPausedUntilMs) {
      body.setVelocity(0, 0)
    } else {
      body.setVelocity(vx * speed, vy * speed)
    }

    // Only run detector distance checks every 200ms (5 times per second)
    if (this.time.now >= this.nextDetectorUpdateAtMs) {
      const nearest = this.nearestGoldDistance(this.player.x, this.player.y)
      const detector = this.detectorValueFromDistance(nearest)

      this.cachedNearest = nearest
      this.cachedDetector = detector
      this.cachedSignal = this.signalLabelFromDistance(nearest)

      const maxRange = 700
      this.cachedCloseness = Phaser.Math.Clamp(1 - nearest / maxRange, 0, 1)

      this.hudSet('detector', String(detector))
      this.hudSet('signal', this.cachedSignal)

      this.nextDetectorUpdateAtMs = this.time.now + 200
    }

    // Subtle HTML pulse when close (no layout thrash: just opacity)
    const detEl = this.hud?.detector
    if (detEl) {
      if (this.cachedDetector >= 75) {
        const t = this.time.now * 0.014
        const a = 0.85 + 0.15 * (0.5 + 0.5 * Math.sin(t))
        detEl.style.opacity = String(a)
      } else {
        detEl.style.opacity = '1'
      }
    }

    // Beep rate + pitch based on distance to hidden gold
    if (Number.isFinite(this.cachedNearest)) {
      const closeness = this.cachedCloseness // 0..1

      // Faster beeps as you approach
      const intervalMs = Phaser.Math.Linear(900, 120, closeness * closeness)

      // Slight pitch rise when very close
      const closeBoost = Phaser.Math.Clamp((closeness - 0.7) / 0.3, 0, 1)
      const freq = Phaser.Math.Linear(420, 520, closeness) + closeBoost * 120

      if (this.time.now >= this.nextBeepAtMs) {
        this.beep(freq, 55)
        this.lastBeepAtMs = this.time.now
        this.nextBeepAtMs = this.time.now + intervalMs
      }
    }

    // Tiny "thump" (no scaling): brighten briefly after a beep
    if (detEl) {
      if (this.cachedDetector >= 65) {
        const dt = this.time.now - this.lastBeepAtMs
        detEl.style.color = dt >= 0 && dt < 90 ? '#ffe08a' : '#d9d2b6'
      } else {
        detEl.style.color = '#d9d2b6'
      }
    }

    // FPS counter update (4Hz)
    if (this.time.now >= this.nextFpsUpdateAtMs) {
      const fps = this.game.loop.actualFps
      this.hudSet('fps', `FPS: ${Math.round(fps)}`)
      this.nextFpsUpdateAtMs = this.time.now + 250
    }

    // Dig action
    if (Phaser.Input.Keyboard.JustDown(this.digKey)) {
      this.tryDig()
    }
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  backgroundColor: '#1f2418', // dark earthy background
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
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 960,
    height: 540
  },
  scene: MainScene
})
