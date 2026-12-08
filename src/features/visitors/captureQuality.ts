export interface ImageQuality {
  brightness: number;
  sharpness: number;
  glare: number;
}
/** Local readability feedback; it makes no claim about document authenticity. */
export function imageQuality(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): ImageQuality {
  const gray = new Float32Array(width * height);
  let brightness = 0,
    white = 0;
  for (let i = 0; i < gray.length; i++) {
    const n = i * 4;
    const value =
      pixels[n] * 0.299 + pixels[n + 1] * 0.587 + pixels[n + 2] * 0.114;
    gray[i] = value;
    brightness += value;
    if (value > 248) white++;
  }
  let sum = 0,
    squared = 0,
    count = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x,
        laplacian =
          gray[i - 1] +
          gray[i + 1] +
          gray[i - width] +
          gray[i + width] -
          4 * gray[i];
      sum += laplacian;
      squared += laplacian * laplacian;
      count++;
    }
  return {
    brightness: brightness / Math.max(1, gray.length),
    glare: white / Math.max(1, gray.length),
    sharpness: count ? squared / count - (sum / count) ** 2 : 0,
  };
}
export function qualityAdvice(quality: ImageQuality): string | null {
  if (quality.brightness < 45)
    return "Move to better lighting so the details are visible.";
  if (
    (quality.brightness > 235 || quality.glare > 0.9) &&
    quality.sharpness < 35
  )
    return "Tilt the ID away from bright light to reduce glare.";
  if (quality.sharpness < 18)
    return "Hold the camera steady and wait for the text to focus.";
  return null;
}
export interface FaceObservation {
  faces: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  yaw: number;
  blink: number;
}
export type FaceChallenge = "center" | "left" | "right" | "blink";
export function faceChallengeMet(
  observation: FaceObservation,
  challenge: FaceChallenge,
): boolean {
  if (
    observation.faces !== 1 ||
    observation.width < 0.18 ||
    observation.width > 0.7 ||
    observation.height < 0.22 ||
    observation.centerX < 0.2 ||
    observation.centerX > 0.8 ||
    observation.centerY < 0.18 ||
    observation.centerY > 0.82
  )
    return false;
  if (challenge === "left") return observation.yaw > 0.12;
  if (challenge === "right") return observation.yaw < -0.12;
  if (challenge === "blink") return observation.blink > 0.55;
  return Math.abs(observation.yaw) < 0.16 && observation.blink < 0.35;
}
