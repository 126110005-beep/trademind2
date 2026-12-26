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
          automation_strategy_id: string | null;
          automation_run_id: string | null;
          automation_signal_session: string | null;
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
      strategy_automation_state: {
        Row: {
          strategy_id: string;
          user_id: string;
          status: "enabled" | "paused" | "stopped";
          starts_at: string;
          cursor_session: string | null;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      strategy_automation_periods: {
        Row: {
          id: string;
          strategy_id: string;
          user_id: string;
          status: "enabled" | "paused" | "stopped";
          starts_at: string;
          ends_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      strategy_automation_runs: {
        Row: {
          id: string;
          user_id: string;
          strategy_id: string;
          occurrence: string;
          status: "queued" | "running" | "succeeded" | "failed" | "skipped" | "stopped";
          attempt: number;
          scheduled_for: string;
          started_at: string | null;
          finished_at: string | null;
          lease_expires_at: string | null;
          cursor_from: string | null;
          cursor_to: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      strategy_automation_events: {
        Row: {
          id: number;
          run_id: string;
          user_id: string;
          strategy_id: string;
          kind: string;
          status: string;
          session: string | null;
          signal_session: string | null;
          request_id: string | null;
          order_id: string | null;
          reason: string | null;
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
      set_strategy_automation: {
        Args: { p_strategy_id: string; p_status: "enabled" | "paused" | "stopped" };
        Returns: Json;
      };
      claim_strategy_automation_run: {
        Args: { p_user_id: string; p_strategy_id: string; p_occurrence: string; p_scheduled_for: string };
        Returns: Json;
      };
      finish_strategy_automation_run: {
        Args: { p_run_id: string; p_user_id: string; p_status: "succeeded" | "failed" | "skipped" | "stopped"; p_cursor_to?: string | null };
        Returns: Json;
      };
      record_strategy_automation_event: {
        Args: {
          p_run_id: string;
          p_user_id: string;
          p_strategy_id: string;
          p_kind: string;
          p_status: string;
          p_session?: string | null;
          p_signal_session?: string | null;
          p_request_id?: string | null;
          p_order_id?: string | null;
          p_reason?: string | null;
        };
        Returns: undefined;
      };
      place_strategy_automation_order: {
        Args: {
          p_run_id: string;
          p_user_id: string;
          p_strategy_id: string;
          p_request_id: string;
          p_signal_session: string;
          p_fill_session: string;
          p_symbol: string;
          p_side: OrderSide;
          p_quantity: number;
          p_price: number;
          p_fees: number;
          p_requested_at: string;
          p_expected_revision: number;
          p_daily_pnl?: number | null;
          p_validation_problem?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
