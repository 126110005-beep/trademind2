import type { OrderSide } from "../paper/types";
import type { Strategy } from "../strategy/schema";

/** Matches supabase/migrations. Change both together. */
export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: { id: string; display_name: string; created_at: string; updated_at: string };
        Insert: never;
        Update: { display_name?: string };
        Relationships: [];
      };
      watchlists: {
        Row: { id: string; user_id: string; name: string; created_at: string; updated_at: string };
        Insert: { name: string };
        Update: { name?: string };
        Relationships: [];
      };
      watchlist_stocks: {
        Row: { watchlist_id: string; user_id: string; symbol: string; added_at: string };
        Insert: { watchlist_id: string; symbol: string };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "watchlist_stocks_watchlist_id_user_id_fkey";
            columns: ["watchlist_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "watchlists";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      strategies: {
        /** `rules` may have been saved by an older version of the site, so it has to be checked when read. */
        Row: { id: string; user_id: string; name: string; rules: unknown; created_at: string; updated_at: string };
        Insert: { name: string; rules: Strategy };
        Update: { name?: string; rules?: Strategy };
        Relationships: [];
      };
      paper_portfolios: {
        Row: {
          user_id: string;
          initial_cash: number;
          cash: number;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      paper_orders: {
        Row: {
          id: string;
          sequence: number;
          user_id: string;
          symbol: string;
          side: OrderSide;
          quantity: number;
          price: number;
          fees: number;
          gross: number;
          session: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      alerts: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          direction: "above" | "below";
          target_price: number;
          enabled: boolean;
          triggered_at: string | null;
          triggered_price: number | null;
          triggered_session: string | null;
          created_at: string;
        };
        Insert: { symbol: string; direction: "above" | "below"; target_price: number };
        Update: {
          enabled?: boolean;
          triggered_at?: string | null;
          triggered_price?: number | null;
          triggered_session?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      delete_own_account: { Args: Record<never, never>; Returns: undefined };
      place_paper_order: {
        Args: {
          p_user_id: string;
          p_symbol: string;
          p_side: OrderSide;
          p_quantity: number;
          p_price: number;
          p_fees: number;
          p_session: string;
        };
        Returns: string;
      };
      reset_paper_portfolio: { Args: Record<never, never>; Returns: undefined };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
