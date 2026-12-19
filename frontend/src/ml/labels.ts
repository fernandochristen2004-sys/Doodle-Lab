/**
 * How each model class appears in the game. The model knows Quick, Draw!
 * category names; some become a different game object (a drawn circle is a
 * ball, a zigzag is a spring, a line is a ramp, a sailboat is any boat).
 * The "circle" class is trained on circles, soccer balls and basketballs.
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
  // Week 3: more objects (the model learns them in the next retraining)
  butterfly: { name: "butterfly", emoji: "🦋" },
  cloud: { name: "cloud", emoji: "☁️" },
  fish: { name: "fish", emoji: "🐟" },
  "flying saucer": { name: "flying saucer", emoji: "🛸" },
  sailboat: { name: "boat", emoji: "⛵" },
  star: { name: "star", emoji: "⭐" },
  train: { name: "train", emoji: "🚂" },
  tree: { name: "tree", emoji: "🌲" },
  // Scenery kids draw all the time
  flower: { name: "flower", emoji: "🌸" },
  moon: { name: "moon", emoji: "🌙" },
  sun: { name: "sun", emoji: "☀️" },
};

/** Shown for drawings the model isn't sure about. */
export const UNKNOWN_LABEL: GameLabel = { name: "mystery object", emoji: "❓" };

export function gameLabel(modelClass: string): GameLabel {
  return GAME_LABELS[modelClass] ?? UNKNOWN_LABEL;
}

/** "a car", "an airplane": the right article for a game name. */
export function withArticle(name: string): string {
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}
