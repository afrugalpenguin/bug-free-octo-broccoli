// The shapes of data/*.json, as the planner reads them. I keep them loose on
// purpose: the JSON carries prose fields the engine never looks at, and a
// recipe edited in the app has to round-trip without losing any of them.

export const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const;
export type MacroKey = (typeof KEYS)[number];
export type Macros = Record<MacroKey, number>;

export interface Food {
  per_100g: Partial<Macros>;
  source?: string;
  [k: string]: unknown;
}

export interface Ingredient {
  food: string;
  grams: number;
  display?: string;
  aisle?: string;
  basketOnly?: boolean;
  macroOnly?: boolean;
  [k: string]: unknown;
}

export interface Recipe {
  name: string;
  category?: string;
  serves?: number;
  ingredients?: Ingredient[];
  from?: [string, number][];
  method?: string[];
  notes?: string;
  splits?: Record<string, number>;
  finishers?: Record<string, Record<string, number>>;
  alias?: string;
  incomplete?: boolean;
  bucket?: string;
  classification?: string;
  source?: string | { book: string; page?: number | string };
  tags?: { activeMinutes?: number; passiveMinutes?: number; [k: string]: unknown };
  serving_suggestion?: string;
  adults?: string;
  basket_notes?: Record<string, string>;
  night_before?: string;
  [k: string]: unknown;
}

export type Day = 'fri' | 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu';

export interface RotationWeek {
  theme: string;
  colour?: string;
  roast: string;
  traybake: string;
  batch_pot: string;
  extra_pot?: string;
  freezer_bag: string;
  dinners: Record<Day, string>;
  lunchbox: string;
  lunchbox_protein: string;
  lunchbox_veg_tray: string;
  lunchbox_dressing: string;
  lunchbox_finishers: Record<string, string>;
  friday_salad: string;
  friday_pizza_topping: string;
  flapjack: string;
  seasonal_swaps?: Record<string, Partial<Record<Day, string>>>;
  saturday_extras?: { recipe: string; note?: string }[];
  // Neither of these is in rotation.json; applySwaps fills them.
  // cooked_on_night: dinners a swap puts on a night nothing else buys for
  // (Thursday, Friday, or a Saturday whose traybake is still made), so the
  // basket includes them. dinner_batches: how many times over a swapped-in
  // dinner is made, so a serves-2 recipe still feeds the four of us.
  cooked_on_night?: { id: string; n: number }[];
  dinner_batches?: Partial<Record<Day, number>>;
  [k: string]: unknown;
}

export interface Rotation {
  display_order: Day[];
  day_order: Day[];
  day_names: Record<Day, string>;
  weeks: Record<string, RotationWeek>;
  [k: string]: unknown;
}

// scaffold.json is mostly prose. I type the parts the engine reads and let the
// rest through.
export interface Scaffold {
  rhythm: { offset: number; to?: number; at?: string; what: string }[];
  friday_pizza: { boys: { recipe: string; notes?: string }; [k: string]: unknown };
  breakfast_bags: { count: number; recipe: string; [k: string]: unknown };
  lunch_boxes: {
    count_per_adult: number;
    total: number;
    build_notes: string;
    protein_schedule: Record<string, { source: string; grams: number; recipe: string; notes?: string }>;
    [k: string]: unknown;
  };
  packed_lunch: { recipe: string; who: string; days: number; made: string; per_day: Record<string, string>; notes: string };
  dressings: { notes: string; [k: string]: unknown };
  freezer_bank: {
    cycle_1: { description: string; weekly_bags: number; pot_bags: number };
    cycle_2_onwards: { description: string; weekly_bags: number; pot_bags: number };
    freezer_week: string;
  };
  cook_order: { step: string; detail: string }[];
  not_made_saturday: { what: string; day?: string }[];
  defaults: {
    delivery_day: string;
    delivery_days_allowed: string[];
    week_start_day: string;
    anchor_date: string;
    current_cycle: string;
    cycle_length_days: number;
  };
  [k: string]: unknown;
}

export interface Plan {
  foods: Record<string, Food>;
  recipes: Record<string, Recipe>;
  rotation: Rotation;
  scaffold: Scaffold;
}

export type Cycle = 1 | 2;
export const WEEKS = ['1', '2', '3', '4'] as const;
