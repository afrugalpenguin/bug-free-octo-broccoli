// The database. Better Auth's four tables first, then the household and its
// plan. Recipes, foods and the rotation are stored as JSON documents in the
// same shape as data/*.json, because the engine reads that shape and a recipe
// is always read and written whole. Swaps and ticks are rows of their own.

import { sql } from 'drizzle-orm';
import {
  boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

// ------------------------------------------------------------- Better Auth

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, t => [index('session_user_idx').on(t.userId)]);

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, t => [index('account_user_idx').on(t.userId)]);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, t => [index('verification_identifier_idx').on(t.identifier)]);

// --------------------------------------------------------------- household

// The defaults match scaffold.defaults; a test holds them together.
export const households = pgTable('households', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  deliveryDay: text('delivery_day').notNull().default('fri'),
  anchorDate: text('anchor_date').notNull().default('2026-08-28'),
  currentCycle: text('current_cycle').notNull().default('auto'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, t => [
  check('households_delivery_day', sql`${t.deliveryDay} in ('thu','fri','sat')`),
  check('households_current_cycle', sql`${t.currentCycle} in ('auto','1','2')`),
  check('households_anchor_date', sql`${t.anchorDate} ~ '^\\d{4}-\\d{2}-\\d{2}$'`),
]);

// A login belongs to at most one household.
export const householdMembers = pgTable('household_members', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().unique().references(() => user.id, { onDelete: 'cascade' }),
  role: text('role').notNull().default('admin'),
  weekStartDay: text('week_start_day').notNull().default('sun'),
}, t => [
  primaryKey({ columns: [t.householdId, t.userId] }),
  check('members_role', sql`${t.role} in ('owner','admin','member')`),
  check('members_week_start', sql`${t.weekStartDay} in ('mon','tue','wed','thu','fri','sat','sun')`),
  uniqueIndex('one_owner_per_household').on(t.householdId).where(sql`${t.role} = 'owner'`),
]);

// ------------------------------------------------------------------- plan

export const foods = pgTable('foods', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.householdId, t.key] })]);

export const recipes = pgTable('recipes', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  data: jsonb('data').notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.householdId, t.id] })]);

// rotation.json and scaffold.json, one row each per household.
export const planDocs = pgTable('plan_docs', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  data: jsonb('data').notNull(),
}, t => [
  primaryKey({ columns: [t.householdId, t.kind] }),
  check('plan_docs_kind', sql`${t.kind} in ('rotation','scaffold')`),
]);

export const dinnerSwaps = pgTable('dinner_swaps', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  week: text('week').notNull(),
  day: text('day').notNull(),
  recipeId: text('recipe_id').notNull(),
  potPolicy: text('pot_policy').notNull().default('bank'),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.householdId, t.week, t.day] }),
  check('swaps_week', sql`${t.week} in ('1','2','3','4')`),
  check('swaps_day', sql`${t.day} in ('fri','sat','sun','mon','tue','wed','thu')`),
  check('swaps_pot_policy', sql`${t.potPolicy} in ('bank','shrink')`),
]);

export const basketTicks = pgTable('basket_ticks', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  week: integer('week').notNull(),
  cycle: integer('cycle').notNull(),
  food: text('food').notNull(),
  tickedBy: text('ticked_by').references(() => user.id, { onDelete: 'set null' }),
  tickedAt: timestamp('ticked_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.householdId, t.week, t.cycle, t.food] }),
  check('ticks_week', sql`${t.week} between 1 and 4`),
  check('ticks_cycle', sql`${t.cycle} in (1, 2)`),
]);
