"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { listNameRule, WRONG } from "../account/rules";
import { requireViewer } from "../account/viewer";
import { findStock } from "../market/universe";
import { createSupabase } from "../supabase/server";

/** `problem` is ready to show. `id` is set when a list was created. */
export interface ListResult {
  problem?: string;
  id?: string;
}

const listId = z.uuid();
const GONE: ListResult = { problem: "That list no longer exists. Reload the page to see your current lists." };

export async function createList(name: string): Promise<ListResult> {
  await requireViewer("/watchlists");
  const parsed = listNameRule.safeParse(name);
  if (!parsed.success) return { problem: WRONG.listName };
  const supabase = await createSupabase();
  const { data, error } = await supabase.from("watchlists").insert({ name: parsed.data }).select("id").single();
  if (error) return explain(error);
  refresh();
  return { id: data.id };
}

export async function renameList(id: string, name: string): Promise<ListResult> {
  await requireViewer("/watchlists");
  const parsed = listNameRule.safeParse(name);
  if (!parsed.success) return { problem: WRONG.listName };
  if (!listId.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const { data, error } = await supabase.from("watchlists").update({ name: parsed.data }).eq("id", id).select("id");
  if (error) return explain(error);
  refresh();
  return data.length ? {} : GONE;
}

export async function deleteList(id: string): Promise<ListResult> {
  await requireViewer("/watchlists");
  if (!listId.safeParse(id).success) return GONE;
  const supabase = await createSupabase();
  const { error } = await supabase.from("watchlists").delete().eq("id", id);
  if (error) return explain(error);
  refresh();
  return {};
}

/** Adds a stock to a list or takes it off. Doing either twice changes nothing. */
export async function setListed(id: string, symbol: string, listed: boolean): Promise<ListResult> {
  await requireViewer("/watchlists");
  if (!listId.safeParse(id).success) return GONE;
  // Any symbol can be taken off, also one that is no longer tracked here.
  if (listed && !findStock(String(symbol))) return { problem: "That stock is not tracked here." };
  const supabase = await createSupabase();
  const { error } = listed
    ? await supabase.from("watchlist_stocks").insert({ watchlist_id: id, symbol })
    : await supabase.from("watchlist_stocks").delete().eq("watchlist_id", id).eq("symbol", String(symbol));
  if (error && !(listed && error.code === "23505")) return explain(error);
  refresh();
  return {};
}

function explain(error: { code: string; message: string; hint: string | null }): ListResult {
  if (error.code === "23505") return { problem: "You already have a list with that name." };
  // Row level security and the foreign key both refuse a list that is not the visitor's own.
  if (error.code === "23503" || error.code === "42501") return GONE;
  if (error.hint === "watchlist_limit" || error.hint === "stock_limit") return { problem: error.message };
  console.error(`[watchlists] ${error.code}: ${error.message}`);
  return { problem: "That was not saved. Try again in a minute." };
}
