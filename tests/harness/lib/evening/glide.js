// How a player with an elytra moves, tick by tick, as the game reckons it (`LivingEntity.travelFallFlying`, 26.4.1 jar).
const GRAVITY = 0.08
const rad = degrees => degrees * Math.PI / 180

/** Where the player looks, as a vector. */
export function lookVector (yaw, pitch) {
  const flat = Math.cos(rad(pitch))
  return { x: -Math.sin(rad(yaw)) * flat, y: -Math.sin(rad(pitch)), z: Math.cos(rad(yaw)) * flat }
}

/** The motion of the next tick from this one's, both in blocks a tick. */
export function glide (motion, yaw, pitch) {
  const look = lookVector(yaw, pitch)
  const flat = Math.hypot(look.x, look.z)
  const speed = Math.hypot(motion.x, motion.z)
  const lift = Math.cos(rad(pitch)) ** 2
  let { x, y, z } = motion
  y += GRAVITY * (-1 + lift * 0.75)
  if (flat > 0) {
    if (y < 0) {
      const turned = y * -0.1 * lift
      x += look.x * turned / flat
      y += turned
      z += look.z * turned / flat
    }
    if (pitch < 0) {
      const climbed = speed * -Math.sin(rad(pitch)) * 0.04
      x -= look.x * climbed / flat
      y += climbed * 3.2
      z -= look.z * climbed / flat
    }
    x += (look.x / flat * speed - x) * 0.1
    z += (look.z / flat * speed - z) * 0.1
  }
  return { x: x * 0.99, y: y * 0.98, z: z * 0.99 }
}
