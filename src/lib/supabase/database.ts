import type { OrderSide, PaperLimitStatus, PaperOrderType } from "../paper/types";
import type { Strategy } from "../strategy/schema";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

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
          max_position_value: number;
          daily_loss_limit: number;
          revision: number;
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
          request_id: string;
          requested_at: string;
          order_type: PaperOrderType;
          limit_order_id: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      paper_limit_orders: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          side: OrderSide;
          quantity: number;
          limit_price: number;
          created_at: string;
          created_session: string;
          processed_through: string;
          status: PaperLimitStatus;
          fill_order_id: string | null;
          fill_session: string | null;
          rejected_session: string | null;
          rejection_reason: string | null;
          cancelled_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      paper_portfolio_snapshots: {
        Row: {
          user_id: string;
          session: string;
          cash: number;
          invested: number;
          value: number;
          realized: number;
          unrealized: number;
          daily_pnl: number;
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
          p_request_id?: string | null;
          p_requested_at?: string | null;
          p_expected_revision?: number | null;
          p_daily_pnl?: number | null;
          p_validation_problem?: string | null;
        };
        Returns: string;
      };
      process_paper_limit_order: {
        Args: {
          p_user_id: string;
          p_limit_order_id: string;
          p_session: string;
          p_price: number;
          p_fees: number;
          p_expected_revision: number;
          p_daily_pnl?: number | null;
          p_validation_problem?: string | null;
        };
        Returns: Json;
      };
      advance_paper_limit_order: {
        Args: { p_user_id: string; p_limit_order_id: string; p_session: string; p_expected_revision: number };
        Returns: Json;
      };
      create_paper_limit_order: {
        Args: {
          p_user_id: string;
          p_symbol: string;
          p_side: OrderSide;
          p_quantity: number;
          p_limit_price: number;
          p_created_session: string;
          p_expected_revision?: number | null;
          p_request_id?: string | null;
        };
        Returns: Json;
      };
      cancel_paper_limit_order: {
        Args: { p_limit_order_id: string; p_expected_revision?: number | null };
        Returns: undefined;
      };
      update_paper_risk_settings: {
        Args: { p_max_position_value: number; p_daily_loss_limit: number; p_expected_revision?: number | null };
        Returns: undefined;
      };
      record_paper_snapshots: {
        Args: { p_user_id: string; p_expected_revision: number; p_snapshots: Json };
        Returns: undefined;
      };
      reset_paper_portfolio: { Args: Record<never, never>; Returns: undefined };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
