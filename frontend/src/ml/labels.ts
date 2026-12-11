/**
 * How each model class appears in the game. The model knows Quick, Draw!
 * category names; some become a different game object (a drawn circle is a
 * ball, a zigzag is a spring, a line is a ramp).
 */
export interface GameLabel {
  name: string; // what the player sees
  emoji: string;
}

export const GAME_LABELS: Record<string, GameLabel> = {
  airplane: { name: "airplane", emoji: "✈️" },
  bicycle: { name: "bicycle", emoji: "🚲" },
  cannon: { name: "cannon", emoji: "💥" },
  car: { name: "car", emoji: "🚗" },
  circle: { name: "ball", emoji: "⚽" },
  helicopter: { name: "helicopter", emoji: "🚁" },
  "hot air balloon": { name: "hot air balloon", emoji: "🎈" },
  line: { name: "ramp", emoji: "📐" },
  parachute: { name: "parachute", emoji: "🪂" },
  skateboard: { name: "skateboard", emoji: "🛹" },
  truck: { name: "truck", emoji: "🚚" },
  zigzag: { name: "spring", emoji: "🌀" },
};

export function gameLabel(modelClass: string): GameLabel {
  return GAME_LABELS[modelClass] ?? { name: modelClass, emoji: "❓" };
}
