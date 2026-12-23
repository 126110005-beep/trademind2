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
    };
    Views: Record<never, never>;
    Functions: { delete_own_account: { Args: Record<never, never>; Returns: undefined } };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
