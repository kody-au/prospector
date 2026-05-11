import Phaser from 'phaser'

// Remove all default margins so the canvas can fill nicely.
document.body.style.margin = '0'
document.body.style.background = '#1f2418' // dark earthy fallback behind the canvas

class MainScene extends Phaser.Scene {
  create() {
    // Large world size (in pixels)
    const worldWidth = 4000
    const worldHeight = 3000

    // Physics + camera bounds match the world
    this.physics.world.setBounds(0, 0, worldWidth, worldHeight)
    this.cameras.main.setBounds(0, 0, worldWidth, worldHeight)

    // Add a subtle border so you can find the world edges
    const border = this.add.rectangle(
      worldWidth / 2,
      worldHeight / 2,
      worldWidth,
      worldHeight
    )
    border.setStrokeStyle(6, 0x2f3524, 1)

    // Minimal, atmospheric terrain noise (drawn once)
    this.addTerrainNoise(worldWidth, worldHeight)

    // Hidden gold nodes (player cannot see them until revealed)
    this.goldNodes = this.spawnHiddenGoldNodes(worldWidth, worldHeight, 20)
    this.foundNuggets = []

    // Small square player
    const playerSize = 20
    this.player = this.add.rectangle(200, 200, playerSize, playerSize, 0xd9d2b6)
    this.physics.add.existing(this.player)
    this.player.body.setCollideWorldBounds(true)

    // WASD movement
    this.keys = this.input.keyboard.addKeys('W,A,S,D')
    this.digKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE)

    // Smooth camera follow
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12)

    // Optional: zoom out a touch so movement feels nicer
    this.cameras.main.setZoom(1)

    // Simple detector UI (fixed to the screen)
    this.detectorText = this.add
      .text(14, 12, '', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: '16px',
        color: '#d9d2b6'
      })
      .setScrollFactor(0)

    this.signalText = this.add
      .text(14, 30, '', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: '13px',
        color: '#9b947f'
      })
      .setScrollFactor(0)

    this.helpText = this.add
      .text(14, 50, 'WASD move • Space dig', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: '13px',
        color: '#9b947f'
      })
      .setScrollFactor(0)

    // Leaderboard panel (top 5 by weight)
    this.leaderboardText = this.add
      .text(14, 78, 'Top Nuggets\n—', {
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: '13px',
        color: '#d9d2b6',
        lineSpacing: 6
      })
      .setScrollFactor(0)

    // Simple procedural beep (no external audio files)
    this.nextBeepAtMs = 0
    this.audioCtx = null
    this.audioEnabled = false
    this.armAudioOnFirstGesture()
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

  addTerrainNoise(worldWidth, worldHeight) {
    // Seeded RNG so the "terrain" is stable on refresh
    const rng = new Phaser.Math.RandomDataGenerator(['prospector'])

    const g = this.add.graphics()

    // Faint patches (very subtle), like darker soil / shadowed ground
    g.fillStyle(0x15180f, 0.12)
    for (let i = 0; i < 80; i++) {
      const x = rng.realInRange(0, worldWidth)
      const y = rng.realInRange(0, worldHeight)
      const w = rng.realInRange(40, 140)
      const h = rng.realInRange(30, 120)
      g.fillRoundedRect(x - w / 2, y - h / 2, w, h, rng.realInRange(6, 18))
    }

    // Tiny speckles (subtle noise dots) across the whole world
    const colors = [0x2a2f20, 0x303625, 0x262b1d, 0x3a402d]
    for (let i = 0; i < 9000; i++) {
      const x = rng.realInRange(0, worldWidth)
      const y = rng.realInRange(0, worldHeight)
      const c = colors[rng.integerInRange(0, colors.length - 1)]
      const a = rng.realInRange(0.04, 0.12)
      const r = rng.realInRange(0.6, 1.6)
      g.fillStyle(c, a)
      g.fillCircle(x, y, r)
    }
  }

  spawnHiddenGoldNodes(worldWidth, worldHeight, count) {
    const rng = new Phaser.Math.RandomDataGenerator(['prospector-gold'])
    const nodes = []

    // Keep nodes away from the very edges (feels nicer to discover)
    const margin = 80

    for (let i = 0; i < count; i++) {
      const x = rng.realInRange(margin, worldWidth - margin)
      const y = rng.realInRange(margin, worldHeight - margin)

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
      this.leaderboardText.setText('Top Nuggets\n—')
      return
    }

    const top = [...this.foundNuggets].sort((a, b) => b.weightGrams - a.weightGrams).slice(0, 5)

    const lines = ['Top Nuggets']
    for (let i = 0; i < top.length; i++) {
      const n = top[i]
      lines.push(`${i + 1}. ${this.formatGrams(n.weightGrams)} • ${n.rarity.name}`)
    }
    this.leaderboardText.setText(lines.join('\n'))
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

      // Nugget popup near the player (screen-space)
      const label = `${found.rarity.name} nugget\n${this.formatGrams(found.weightGrams)} • $${found.value}`
      const popup = this.add
        .text(0, 0, label, {
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          fontSize: '18px',
          color: found.rarity.color,
          align: 'center'
        })
        .setScrollFactor(0)

      popup.setPosition(this.scale.width / 2 - popup.width / 2, this.scale.height * 0.18)

      this.tweens.add({
        targets: popup,
        y: popup.y - 16,
        alpha: 0,
        duration: 900,
        ease: 'Sine.easeOut',
        onComplete: () => popup.destroy()
      })

      // Tiny pulse on the revealed ring
      this.tweens.add({
        targets: found.ring,
        scale: { from: 0.7, to: 1.1 },
        alpha: { from: 0.2, to: 0.85 },
        duration: 450,
        yoyo: true,
        ease: 'Sine.easeInOut'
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

      miss.setPosition(this.scale.width / 2 - miss.width / 2, this.scale.height * 0.18)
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

    body.setVelocity(vx * speed, vy * speed)

    // Update detector UI
    const nearest = this.nearestGoldDistance(this.player.x, this.player.y)
    const detector = this.detectorValueFromDistance(nearest)
    this.detectorText.setText(`Detector: ${detector}`)
    this.signalText.setText(this.signalLabelFromDistance(nearest))

    // Subtle visual pulse when close
    if (detector >= 75) {
      const t = this.time.now * 0.014
      const s = 1 + 0.06 * (0.5 + 0.5 * Math.sin(t))
      this.detectorText.setScale(s)
    } else {
      this.detectorText.setScale(1)
    }

    // Beep rate + pitch based on distance to hidden gold
    if (Number.isFinite(nearest)) {
      const maxRange = 700
      const closeness = Phaser.Math.Clamp(1 - nearest / maxRange, 0, 1) // 0..1

      // Faster beeps as you approach
      const intervalMs = Phaser.Math.Linear(900, 120, closeness * closeness)

      // Slight pitch rise when very close
      const closeBoost = Phaser.Math.Clamp((closeness - 0.7) / 0.3, 0, 1)
      const freq = Phaser.Math.Linear(420, 520, closeness) + closeBoost * 120

      if (this.time.now >= this.nextBeepAtMs) {
        this.beep(freq, 55)
        this.nextBeepAtMs = this.time.now + intervalMs

        // Tiny "thump" on the detector when it beeps and you're close
        if (detector >= 65) {
          this.tweens.add({
            targets: this.detectorText,
            scale: 1.12,
            duration: 70,
            yoyo: true,
            ease: 'Sine.easeOut'
          })
        }
      }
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
