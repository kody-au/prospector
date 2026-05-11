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

    // Small square player
    const playerSize = 20
    this.player = this.add.rectangle(200, 200, playerSize, playerSize, 0xd9d2b6)
    this.physics.add.existing(this.player)
    this.player.body.setCollideWorldBounds(true)

    // WASD movement
    this.keys = this.input.keyboard.addKeys('W,A,S,D')

    // Smooth camera follow
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12)

    // Optional: zoom out a touch so movement feels nicer
    this.cameras.main.setZoom(1)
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
