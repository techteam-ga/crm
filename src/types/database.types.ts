// GENERATED FILE — do not edit by hand.
// Source: supabase/migrations/*.sql. Regenerate with `npm run db:types:offline` (no Docker needed)
// or `npm run db:types` (local Supabase stack). A test fails if this file is out of date.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14";
  };
  public: {
    Tables: {
      associate_closure: {
        Row: {
          ancestor_id: string;
          depth: number;
          descendant_id: string;
        };
        ComputedFields: never;
        Insert: {
          ancestor_id: string;
          depth: number;
          descendant_id: string;
        };
        Update: {
          ancestor_id?: string;
          depth?: number;
          descendant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "associate_closure_ancestor_id_fkey";
            columns: ["ancestor_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_closure_descendant_id_fkey";
            columns: ["descendant_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
        ];
      };
      associate_code_counters: {
        Row: {
          created_at: string;
          description: string;
          is_placeholder: boolean;
          last_seq: number;
          pad_width: number;
          prefix: string;
          series: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description: string;
          is_placeholder: boolean;
          last_seq?: number;
          pad_width: number;
          prefix: string;
          series: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          is_placeholder?: boolean;
          last_seq?: number;
          pad_width?: number;
          prefix?: string;
          series?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      associate_documents: {
        Row: {
          associate_id: string;
          content_type: string;
          created_at: string;
          created_by: string;
          document_type_id: string;
          id: string;
          original_filename: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          associate_id: string;
          content_type: string;
          created_at?: string;
          created_by: string;
          document_type_id: string;
          id?: string;
          original_filename: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        Update: {
          associate_id?: string;
          content_type?: string;
          created_at?: string;
          created_by?: string;
          document_type_id?: string;
          id?: string;
          original_filename?: string;
          sha256?: string;
          size_bytes?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "associate_documents_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_documents_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_documents_document_type_id_fkey";
            columns: ["document_type_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
        ];
      };
      associate_joining_fees: {
        Row: {
          amount: number;
          associate_id: string;
          created_at: string;
          mode: string;
          paid_on: string;
          reference: string;
          status: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          associate_id: string;
          created_at?: string;
          mode: string;
          paid_on: string;
          reference: string;
          status?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          amount?: number;
          associate_id?: string;
          created_at?: string;
          mode?: string;
          paid_on?: string;
          reference?: string;
          status?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "associate_joining_fees_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_joining_fees_verified_by_fkey";
            columns: ["verified_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      associate_nominees: {
        Row: {
          associate_id: string;
          created_at: string;
          name: string;
          phone: string | null;
          relationship: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          associate_id: string;
          created_at?: string;
          name: string;
          phone?: string | null;
          relationship?: string | null;
          updated_at?: string;
        };
        Update: {
          associate_id?: string;
          created_at?: string;
          name?: string;
          phone?: string | null;
          relationship?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "associate_nominees_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
        ];
      };
      associate_profiles: {
        Row: {
          address_line: string | null;
          associate_id: string;
          bank_account_holder: string | null;
          bank_account_number: string | null;
          bank_ifsc: string | null;
          bank_name: string | null;
          city: string | null;
          created_at: string;
          date_of_birth: string | null;
          pincode: string | null;
          state: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_line?: string | null;
          associate_id: string;
          bank_account_holder?: string | null;
          bank_account_number?: string | null;
          bank_ifsc?: string | null;
          bank_name?: string | null;
          city?: string | null;
          created_at?: string;
          date_of_birth?: string | null;
          pincode?: string | null;
          state?: string | null;
          updated_at?: string;
        };
        Update: {
          address_line?: string | null;
          associate_id?: string;
          bank_account_holder?: string | null;
          bank_account_number?: string | null;
          bank_ifsc?: string | null;
          bank_name?: string | null;
          city?: string | null;
          created_at?: string;
          date_of_birth?: string | null;
          pincode?: string | null;
          state?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "associate_profiles_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
        ];
      };
      associate_rank_history: {
        Row: {
          actor_id: string;
          associate_id: string;
          created_at: string;
          effective_at: string;
          from_rank_id: string | null;
          id: string;
          reason: string;
          seq: number;
          to_rank_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          associate_id: string;
          created_at?: string;
          effective_at?: string;
          from_rank_id?: string | null;
          id?: string;
          reason: string;
          seq: number;
          to_rank_id: string;
        };
        Update: {
          actor_id?: string;
          associate_id?: string;
          created_at?: string;
          effective_at?: string;
          from_rank_id?: string | null;
          id?: string;
          reason?: string;
          seq?: number;
          to_rank_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "associate_rank_history_actor_id_fkey";
            columns: ["actor_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_rank_history_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_rank_history_from_rank_id_fkey";
            columns: ["from_rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associate_rank_history_to_rank_id_fkey";
            columns: ["to_rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
        ];
      };
      associates: {
        Row: {
          aadhaar: string | null;
          applicant_user_id: string | null;
          approval_status: string;
          associate_code: string | null;
          code_seq: number | null;
          code_series: string | null;
          created_at: string;
          created_by: string | null;
          deactivated_at: string | null;
          deactivated_by: string | null;
          decided_at: string | null;
          decided_by: string | null;
          email: string | null;
          full_name: string;
          gst: string | null;
          id: string;
          idempotency_key: string;
          joining_date: string;
          mobile: string | null;
          onboarding_status: string;
          pan: string | null;
          profession: string | null;
          profile_completed_at: string | null;
          rank_id: string;
          reject_reason: string | null;
          source: string;
          sponsor_code: string | null;
          sponsor_id: string | null;
          status: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          aadhaar?: string | null;
          applicant_user_id?: string | null;
          approval_status?: string;
          associate_code?: string | null;
          code_seq?: number | null;
          code_series?: string | null;
          created_at?: string;
          created_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          email?: string | null;
          full_name: string;
          gst?: string | null;
          id?: string;
          idempotency_key: string;
          joining_date: string;
          mobile?: string | null;
          onboarding_status?: string;
          pan?: string | null;
          profession?: string | null;
          profile_completed_at?: string | null;
          rank_id: string;
          reject_reason?: string | null;
          source?: string;
          sponsor_code?: string | null;
          sponsor_id?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Update: {
          aadhaar?: string | null;
          applicant_user_id?: string | null;
          approval_status?: string;
          associate_code?: string | null;
          code_seq?: number | null;
          code_series?: string | null;
          created_at?: string;
          created_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          email?: string | null;
          full_name?: string;
          gst?: string | null;
          id?: string;
          idempotency_key?: string;
          joining_date?: string;
          mobile?: string | null;
          onboarding_status?: string;
          pan?: string | null;
          profession?: string | null;
          profile_completed_at?: string | null;
          rank_id?: string;
          reject_reason?: string | null;
          source?: string;
          sponsor_code?: string | null;
          sponsor_id?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "associates_applicant_user_id_fkey";
            columns: ["applicant_user_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_code_series_fkey";
            columns: ["code_series"];
            referencedRelation: "associate_code_counters";
            referencedColumns: ["series"];
          },
          {
            foreignKeyName: "associates_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_deactivated_by_fkey";
            columns: ["deactivated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_decided_by_fkey";
            columns: ["decided_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_rank_id_fkey";
            columns: ["rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_sponsor_id_fkey";
            columns: ["sponsor_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "associates_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_login: string | null;
          after: Json | null;
          before: Json | null;
          entity_id: string | null;
          entity_type: string | null;
          id: number;
          ip: unknown;
          occurred_at: string;
          outcome: string;
          request_id: string | null;
          user_agent: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_login?: string | null;
          after?: Json | null;
          before?: Json | null;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: never;
          ip?: unknown;
          occurred_at?: string;
          outcome?: string;
          request_id?: string | null;
          user_agent?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_login?: string | null;
          after?: Json | null;
          before?: Json | null;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: never;
          ip?: unknown;
          occurred_at?: string;
          outcome?: string;
          request_id?: string | null;
          user_agent?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey";
            columns: ["actor_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      bookings: {
        Row: {
          associate_id: string | null;
          booked_at: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string | null;
          customer_id: string;
          discount: number | null;
          id: string;
          payment_plan: string | null;
          plot_id: string;
          rate: number | null;
          released_at: string | null;
          released_by: string | null;
          reserved_at: string;
          reserved_until: string;
          status: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          associate_id?: string | null;
          booked_at?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          customer_id: string;
          discount?: number | null;
          id?: string;
          payment_plan?: string | null;
          plot_id: string;
          rate?: number | null;
          released_at?: string | null;
          released_by?: string | null;
          reserved_at?: string;
          reserved_until: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          associate_id?: string | null;
          booked_at?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          customer_id?: string;
          discount?: number | null;
          id?: string;
          payment_plan?: string | null;
          plot_id?: string;
          rate?: number | null;
          released_at?: string | null;
          released_by?: string | null;
          reserved_at?: string;
          reserved_until?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_cancelled_by_fkey";
            columns: ["cancelled_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_completed_by_fkey";
            columns: ["completed_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plot_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plots";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_released_by_fkey";
            columns: ["released_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      cancellation_cases: {
        Row: {
          approval_remark: string | null;
          approved_at: string | null;
          approved_by: string | null;
          booking_id: string;
          booking_status_at_open: string;
          commission_amount: number;
          commission_reason: string | null;
          customer_id: string;
          executed_at: string | null;
          executed_by: string | null;
          gst_amount: number;
          gst_applicable: boolean;
          gst_base_amount: number | null;
          gst_rate: number | null;
          id: string;
          idempotency_key: string;
          initiated_at: string;
          initiated_by: string;
          input_fingerprint: string;
          origin: string;
          paid_count: number;
          paid_gateway: number;
          paid_manual: number;
          paid_total: number;
          plot_id: string;
          reason: string;
          red_approval_id: string | null;
          refund_amount: number | null;
          shortfall_amount: number | null;
          state: string;
          total_deductions: number;
          withdrawn_at: string | null;
          withdrawn_by: string | null;
          withdrawn_reason: string | null;
        };
        ComputedFields: never;
        Insert: {
          approval_remark?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          booking_id: string;
          booking_status_at_open: string;
          commission_amount?: number;
          commission_reason?: string | null;
          customer_id: string;
          executed_at?: string | null;
          executed_by?: string | null;
          gst_amount?: number;
          gst_applicable: boolean;
          gst_base_amount?: number | null;
          gst_rate?: number | null;
          id?: string;
          idempotency_key: string;
          initiated_at?: string;
          initiated_by: string;
          input_fingerprint: string;
          origin: string;
          paid_count: number;
          paid_gateway: number;
          paid_manual: number;
          paid_total: number;
          plot_id: string;
          reason: string;
          red_approval_id?: string | null;
          refund_amount?: number | null;
          shortfall_amount?: number | null;
          state: string;
          total_deductions: number;
          withdrawn_at?: string | null;
          withdrawn_by?: string | null;
          withdrawn_reason?: string | null;
        };
        Update: {
          approval_remark?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          booking_id?: string;
          booking_status_at_open?: string;
          commission_amount?: number;
          commission_reason?: string | null;
          customer_id?: string;
          executed_at?: string | null;
          executed_by?: string | null;
          gst_amount?: number;
          gst_applicable?: boolean;
          gst_base_amount?: number | null;
          gst_rate?: number | null;
          id?: string;
          idempotency_key?: string;
          initiated_at?: string;
          initiated_by?: string;
          input_fingerprint?: string;
          origin?: string;
          paid_count?: number;
          paid_gateway?: number;
          paid_manual?: number;
          paid_total?: number;
          plot_id?: string;
          reason?: string;
          red_approval_id?: string | null;
          refund_amount?: number | null;
          shortfall_amount?: number | null;
          state?: string;
          total_deductions?: number;
          withdrawn_at?: string | null;
          withdrawn_by?: string | null;
          withdrawn_reason?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cancellation_cases_approved_by_fkey";
            columns: ["approved_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_executed_by_fkey";
            columns: ["executed_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_initiated_by_fkey";
            columns: ["initiated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plot_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plots";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_red_approval_id_fkey";
            columns: ["red_approval_id"];
            referencedRelation: "emi_red_approvals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_withdrawn_by_fkey";
            columns: ["withdrawn_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      cancellation_government_fees: {
        Row: {
          amount: number;
          case_id: string;
          description: string;
          id: string;
          reference: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          case_id: string;
          description: string;
          id?: string;
          reference?: string | null;
        };
        Update: {
          amount?: number;
          case_id?: string;
          description?: string;
          id?: string;
          reference?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cancellation_government_fees_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_case_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_government_fees_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_cases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_government_fees_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_refund_summary";
            referencedColumns: ["case_id"];
          },
        ];
      };
      cancellation_other_deductions: {
        Row: {
          amount: number;
          case_id: string;
          id: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          case_id: string;
          id?: string;
          reason: string;
        };
        Update: {
          amount?: number;
          case_id?: string;
          id?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cancellation_other_deductions_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_case_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_other_deductions_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_cases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_other_deductions_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_refund_summary";
            referencedColumns: ["case_id"];
          },
        ];
      };
      commissions: {
        Row: {
          amount: number;
          associate_id: string;
          base: number | null;
          booking_id: string | null;
          created_at: string;
          id: string;
          investment_id: string | null;
          payout_id: string | null;
          pct: number | null;
          rank_id: string | null;
          review: boolean;
          review_note: string | null;
          source_associate_id: string | null;
          status: string;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          associate_id: string;
          base?: number | null;
          booking_id?: string | null;
          created_at?: string;
          id?: string;
          investment_id?: string | null;
          payout_id?: string | null;
          pct?: number | null;
          rank_id?: string | null;
          review?: boolean;
          review_note?: string | null;
          source_associate_id?: string | null;
          status?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          associate_id?: string;
          base?: number | null;
          booking_id?: string | null;
          created_at?: string;
          id?: string;
          investment_id?: string | null;
          payout_id?: string | null;
          pct?: number | null;
          rank_id?: string | null;
          review?: boolean;
          review_note?: string | null;
          source_associate_id?: string | null;
          status?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "commissions_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commissions_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "commissions_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "commissions_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commissions_investment_fk";
            columns: ["investment_id"];
            referencedRelation: "investments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commissions_payout_fk";
            columns: ["payout_id"];
            referencedRelation: "payouts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commissions_rank_id_fkey";
            columns: ["rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "commissions_source_associate_id_fkey";
            columns: ["source_associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_documents: {
        Row: {
          content_type: string;
          created_at: string;
          created_by: string | null;
          customer_id: string;
          document_type_id: string;
          id: string;
          original_filename: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          content_type: string;
          created_at?: string;
          created_by?: string | null;
          customer_id: string;
          document_type_id: string;
          id?: string;
          original_filename: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        Update: {
          content_type?: string;
          created_at?: string;
          created_by?: string | null;
          customer_id?: string;
          document_type_id?: string;
          id?: string;
          original_filename?: string;
          sha256?: string;
          size_bytes?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_documents_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_documents_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "customer_documents_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_documents_document_type_id_fkey";
            columns: ["document_type_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
        ];
      };
      customers: {
        Row: {
          aadhaar: string | null;
          address: string | null;
          associate_id: string | null;
          created_at: string;
          created_by: string | null;
          email: string | null;
          gst: string | null;
          id: string;
          name: string;
          pan: string | null;
          phone: string | null;
          source_id: string | null;
          updated_at: string;
          updated_by: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          aadhaar?: string | null;
          address?: string | null;
          associate_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          gst?: string | null;
          id?: string;
          name: string;
          pan?: string | null;
          phone?: string | null;
          source_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Update: {
          aadhaar?: string | null;
          address?: string | null;
          associate_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          email?: string | null;
          gst?: string | null;
          id?: string;
          name?: string;
          pan?: string | null;
          phone?: string | null;
          source_id?: string | null;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "customers_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customers_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customers_source_id_fkey";
            columns: ["source_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customers_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customers_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      emi_allocations: {
        Row: {
          amount: number;
          booking_id: string;
          created_at: string;
          customer_id: string;
          id: string;
          instalment_id: string;
          payment_date: string;
          payment_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          created_at?: string;
          customer_id: string;
          id?: string;
          instalment_id: string;
          payment_date: string;
          payment_id: string;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          created_at?: string;
          customer_id?: string;
          id?: string;
          instalment_id?: string;
          payment_date?: string;
          payment_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "emi_allocations_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalment_state";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_allocations_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalments";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_allocations_payment_id_booking_id_customer_id_amount_fkey";
            columns: ["payment_id", "booking_id", "customer_id", "amount"];
            referencedRelation: "payments";
            referencedColumns: ["id", "booking_id", "customer_id", "amount"];
          },
        ];
      };
      emi_check_runs: {
        Row: {
          bookings_evaluated: number;
          completed_at: string;
          red_requests: number;
          run_date: string;
          transitions: number;
        };
        ComputedFields: never;
        Insert: {
          bookings_evaluated: number;
          completed_at?: string;
          red_requests: number;
          run_date: string;
          transitions: number;
        };
        Update: {
          bookings_evaluated?: number;
          completed_at?: string;
          red_requests?: number;
          run_date?: string;
          transitions?: number;
        };
        Relationships: [];
      };
      emi_instalments: {
        Row: {
          amount: number;
          booking_id: string;
          created_at: string;
          created_by: string;
          customer_id: string;
          due_date: string;
          id: string;
          seq: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          created_at?: string;
          created_by: string;
          customer_id: string;
          due_date: string;
          id?: string;
          seq: number;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          created_at?: string;
          created_by?: string;
          customer_id?: string;
          due_date?: string;
          id?: string;
          seq?: number;
        };
        Relationships: [
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "emi_instalments_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      emi_red_approvals: {
        Row: {
          booking_id: string;
          customer_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision: string;
          id: string;
          remark: string | null;
          requested_at: string;
          requested_for_date: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          customer_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string;
          id?: string;
          remark?: string | null;
          requested_at?: string;
          requested_for_date: string;
        };
        Update: {
          booking_id?: string;
          customer_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: string;
          id?: string;
          remark?: string | null;
          requested_at?: string;
          requested_for_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "emi_red_approvals_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "emi_red_approvals_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "emi_red_approvals_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emi_red_approvals_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "emi_red_approvals_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "emi_red_approvals_decided_by_fkey";
            columns: ["decided_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      emi_status_history: {
        Row: {
          as_of: string;
          booking_id: string;
          colour: string | null;
          id: string;
          missed_run: number;
          missed_total: number;
          recorded_at: string;
        };
        ComputedFields: never;
        Insert: {
          as_of: string;
          booking_id: string;
          colour?: string | null;
          id?: string;
          missed_run: number;
          missed_total: number;
          recorded_at?: string;
        };
        Update: {
          as_of?: string;
          booking_id?: string;
          colour?: string | null;
          id?: string;
          missed_run?: number;
          missed_total?: number;
          recorded_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "emi_status_history_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "emi_status_history_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "emi_status_history_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
        ];
      };
      full_payment_dues: {
        Row: {
          booking_id: string;
          created_at: string;
          customer_id: string;
          due_date: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          created_at?: string;
          customer_id: string;
          due_date: string;
        };
        Update: {
          booking_id?: string;
          created_at?: string;
          customer_id?: string;
          due_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "full_payment_dues_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "full_payment_dues_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id"];
          },
          {
            foreignKeyName: "full_payment_dues_booking_id_fkey";
            columns: ["booking_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "full_payment_dues_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "full_payment_dues_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ];
      };
      investments: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string;
          id: string;
          idempotency_key: string;
          investor_id: string;
          note: string | null;
          payment_reference: string | null;
          payment_status: string;
          project_id: string | null;
          sponsor_associate_id: string | null;
          sponsor_code_entered: string | null;
          updated_at: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by: string;
          id?: string;
          idempotency_key: string;
          investor_id: string;
          note?: string | null;
          payment_reference?: string | null;
          payment_status?: string;
          project_id?: string | null;
          sponsor_associate_id?: string | null;
          sponsor_code_entered?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string;
          id?: string;
          idempotency_key?: string;
          investor_id?: string;
          note?: string | null;
          payment_reference?: string | null;
          payment_status?: string;
          project_id?: string | null;
          sponsor_associate_id?: string | null;
          sponsor_code_entered?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "investments_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investments_investor_id_fkey";
            columns: ["investor_id"];
            referencedRelation: "investors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investments_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "investments_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investments_sponsor_associate_id_fkey";
            columns: ["sponsor_associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investments_verified_by_fkey";
            columns: ["verified_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      investor_code_counters: {
        Row: {
          is_placeholder: boolean;
          last_seq: number;
          pad_width: number;
          prefix: string;
          series: string;
        };
        ComputedFields: never;
        Insert: {
          is_placeholder: boolean;
          last_seq?: number;
          pad_width: number;
          prefix: string;
          series: string;
        };
        Update: {
          is_placeholder?: boolean;
          last_seq?: number;
          pad_width?: number;
          prefix?: string;
          series?: string;
        };
        Relationships: [];
      };
      investors: {
        Row: {
          created_at: string;
          created_by: string;
          email: string | null;
          full_name: string;
          id: string;
          investor_code: string;
          mobile: string | null;
          status: string;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          email?: string | null;
          full_name: string;
          id?: string;
          investor_code: string;
          mobile?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          email?: string | null;
          full_name?: string;
          id?: string;
          investor_code?: string;
          mobile?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "investors_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "investors_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      late_penalties: {
        Row: {
          amount: number;
          as_of: string;
          booking_id: string;
          created_at: string;
          customer_id: string;
          id: string;
          instalment_id: string;
          rule_type: string;
          rule_value: number;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          as_of: string;
          booking_id: string;
          created_at?: string;
          customer_id: string;
          id?: string;
          instalment_id: string;
          rule_type: string;
          rule_value: number;
        };
        Update: {
          amount?: number;
          as_of?: string;
          booking_id?: string;
          created_at?: string;
          customer_id?: string;
          id?: string;
          instalment_id?: string;
          rule_type?: string;
          rule_value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "late_penalties_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalment_state";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "late_penalties_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalments";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
        ];
      };
      ledger_entries: {
        Row: {
          amount: number;
          booking_id: string;
          customer_id: string;
          entry_type: string;
          id: string;
          leg: string;
          posted_at: string;
          posted_by: string | null;
          source_id: string;
          source_type: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          customer_id: string;
          entry_type: string;
          id?: string;
          leg?: string;
          posted_at?: string;
          posted_by?: string | null;
          source_id: string;
          source_type: string;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          customer_id?: string;
          entry_type?: string;
          id?: string;
          leg?: string;
          posted_at?: string;
          posted_by?: string | null;
          source_id?: string;
          source_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_entry_type_fkey";
            columns: ["entry_type"];
            referencedRelation: "ledger_entry_types";
            referencedColumns: ["entry_type"];
          },
          {
            foreignKeyName: "ledger_entries_posted_by_fkey";
            columns: ["posted_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_entry_types: {
        Row: {
          description: string | null;
          entry_type: string;
          is_placeholder: boolean;
          side: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          entry_type: string;
          is_placeholder?: boolean;
          side: string;
        };
        Update: {
          description?: string | null;
          entry_type?: string;
          is_placeholder?: boolean;
          side?: string;
        };
        Relationships: [];
      };
      master_items: {
        Row: {
          code: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          is_active: boolean;
          label: string;
          master_type: string;
          meta: NonNullable<Json>;
          sort_order: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          code?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          label: string;
          master_type: string;
          meta?: NonNullable<Json>;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          code?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_active?: boolean;
          label?: string;
          master_type?: string;
          meta?: NonNullable<Json>;
          sort_order?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "master_items_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "master_items_master_type_fkey";
            columns: ["master_type"];
            referencedRelation: "master_types";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "master_items_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      master_types: {
        Row: {
          created_at: string;
          key: string;
          label: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          key: string;
          label: string;
        };
        Update: {
          created_at?: string;
          key?: string;
          label?: string;
        };
        Relationships: [];
      };
      nominees: {
        Row: {
          created_at: string;
          created_by: string | null;
          customer_id: string;
          id: string;
          name: string;
          phone: string | null;
          relationship: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          customer_id: string;
          id?: string;
          name: string;
          phone?: string | null;
          relationship?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          customer_id?: string;
          id?: string;
          name?: string;
          phone?: string | null;
          relationship?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "nominees_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "nominees_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "nominees_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "nominees_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          archived_at: string | null;
          body: string | null;
          created_at: string;
          dedupe_key: string | null;
          entity_id: string | null;
          entity_type: string | null;
          id: string;
          kind: string;
          link: string | null;
          read_at: string | null;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          body?: string | null;
          created_at?: string;
          dedupe_key?: string | null;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: string;
          kind: string;
          link?: string | null;
          read_at?: string | null;
          title: string;
          user_id: string;
        };
        Update: {
          archived_at?: string | null;
          body?: string | null;
          created_at?: string;
          dedupe_key?: string | null;
          entity_id?: string | null;
          entity_type?: string | null;
          id?: string;
          kind?: string;
          link?: string | null;
          read_at?: string | null;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_reversals: {
        Row: {
          amount: number;
          booking_id: string;
          customer_id: string;
          id: string;
          payment_id: string;
          reason: string;
          receipt_id: string | null;
          reversed_at: string;
          reversed_by: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          customer_id: string;
          id?: string;
          payment_id: string;
          reason: string;
          receipt_id?: string | null;
          reversed_at?: string;
          reversed_by: string;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          customer_id?: string;
          id?: string;
          payment_id?: string;
          reason?: string;
          receipt_id?: string | null;
          reversed_at?: string;
          reversed_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_reversals_payment_id_booking_id_customer_id_amount_fkey";
            columns: ["payment_id", "booking_id", "customer_id", "amount"];
            referencedRelation: "payments";
            referencedColumns: ["id", "booking_id", "customer_id", "amount"];
          },
          {
            foreignKeyName: "payment_reversals_receipt_id_fkey";
            columns: ["receipt_id"];
            referencedRelation: "receipts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_reversals_reversed_by_fkey";
            columns: ["reversed_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      payments: {
        Row: {
          amount: number;
          booking_id: string;
          collected_by: string;
          created_at: string;
          customer_id: string;
          id: string;
          idempotency_key: string;
          payment_date: string;
          payment_mode_id: string;
          payment_type_id: string;
          pg_transaction_id: string | null;
          source: string;
          txn_ref: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          collected_by: string;
          created_at?: string;
          customer_id: string;
          id?: string;
          idempotency_key: string;
          payment_date: string;
          payment_mode_id: string;
          payment_type_id: string;
          pg_transaction_id?: string | null;
          source?: string;
          txn_ref?: string | null;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          collected_by?: string;
          created_at?: string;
          customer_id?: string;
          id?: string;
          idempotency_key?: string;
          payment_date?: string;
          payment_mode_id?: string;
          payment_type_id?: string;
          pg_transaction_id?: string | null;
          source?: string;
          txn_ref?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "payments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "payments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "payments_collected_by_fkey";
            columns: ["collected_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_payment_mode_id_fkey";
            columns: ["payment_mode_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_payment_type_id_fkey";
            columns: ["payment_type_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transaction_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      payout_stage_history: {
        Row: {
          actor_id: string;
          at: string;
          from_status: string | null;
          id: string;
          note: string | null;
          payout_id: string;
          seq: number;
          to_status: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          at?: string;
          from_status?: string | null;
          id?: string;
          note?: string | null;
          payout_id: string;
          seq: number;
          to_status: string;
        };
        Update: {
          actor_id?: string;
          at?: string;
          from_status?: string | null;
          id?: string;
          note?: string | null;
          payout_id?: string;
          seq?: number;
          to_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payout_stage_history_actor_id_fkey";
            columns: ["actor_id"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payout_stage_history_payout_id_fkey";
            columns: ["payout_id"];
            referencedRelation: "payouts";
            referencedColumns: ["id"];
          },
        ];
      };
      payouts: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          associate_id: string;
          created_at: string;
          generated_at: string;
          generated_by: string;
          id: string;
          line_count: number;
          paid_at: string | null;
          paid_by: string | null;
          paid_on: string | null;
          payable_at: string | null;
          payable_by: string | null;
          payment_reference: string | null;
          payout_no: number;
          reject_reason: string | null;
          rejected_at: string | null;
          rejected_by: string | null;
          status: string;
          total_amount: number;
          updated_at: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          associate_id: string;
          created_at?: string;
          generated_at?: string;
          generated_by: string;
          id?: string;
          line_count: number;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_on?: string | null;
          payable_at?: string | null;
          payable_by?: string | null;
          payment_reference?: string | null;
          payout_no?: never;
          reject_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          status?: string;
          total_amount: number;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          associate_id?: string;
          created_at?: string;
          generated_at?: string;
          generated_by?: string;
          id?: string;
          line_count?: number;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_on?: string | null;
          payable_at?: string | null;
          payable_by?: string | null;
          payment_reference?: string | null;
          payout_no?: never;
          reject_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          status?: string;
          total_amount?: number;
          updated_at?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payouts_approved_by_fkey";
            columns: ["approved_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_generated_by_fkey";
            columns: ["generated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_paid_by_fkey";
            columns: ["paid_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_payable_by_fkey";
            columns: ["payable_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_rejected_by_fkey";
            columns: ["rejected_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payouts_verified_by_fkey";
            columns: ["verified_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      permission_actions: {
        Row: {
          created_at: string;
          key: string;
          label: string;
          module_key: string;
          srs_refs: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          key: string;
          label: string;
          module_key: string;
          srs_refs?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          key?: string;
          label?: string;
          module_key?: string;
          srs_refs?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "permission_actions_module_key_fkey";
            columns: ["module_key"];
            referencedRelation: "permission_modules";
            referencedColumns: ["key"];
          },
        ];
      };
      permission_modules: {
        Row: {
          created_at: string;
          key: string;
          label: string;
          released: boolean;
          sort_order: number;
          srs_refs: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          key: string;
          label: string;
          released?: boolean;
          sort_order?: number;
          srs_refs?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          key?: string;
          label?: string;
          released?: boolean;
          sort_order?: number;
          srs_refs?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      pg_reconciliations: {
        Row: {
          id: string;
          note: string;
          pg_transaction_id: string;
          reconciled_at: string;
          reconciled_by: string;
          status_at_time: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          note: string;
          pg_transaction_id: string;
          reconciled_at?: string;
          reconciled_by: string;
          status_at_time: string;
        };
        Update: {
          id?: string;
          note?: string;
          pg_transaction_id?: string;
          reconciled_at?: string;
          reconciled_by?: string;
          status_at_time?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pg_reconciliations_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transaction_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pg_reconciliations_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transactions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pg_reconciliations_reconciled_by_fkey";
            columns: ["reconciled_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      pg_transactions: {
        Row: {
          amount: number;
          amount_paise: number | null;
          booking_id: string;
          created_at: string;
          created_by: string;
          currency: string;
          customer_id: string;
          failure_code: string | null;
          gateway: string;
          gateway_order_id: string | null;
          gateway_payment_id: string | null;
          id: string;
          idempotency_key: string;
          instalment_id: string | null;
          mode: string;
          payment_mode_id: string;
          payment_type_id: string;
          review_reason: string | null;
          status: string;
          updated_at: string;
          verified_via: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          amount_paise?: never;
          booking_id: string;
          created_at?: string;
          created_by: string;
          currency?: string;
          customer_id: string;
          failure_code?: string | null;
          gateway?: string;
          gateway_order_id?: string | null;
          gateway_payment_id?: string | null;
          id?: string;
          idempotency_key: string;
          instalment_id?: string | null;
          mode: string;
          payment_mode_id: string;
          payment_type_id: string;
          review_reason?: string | null;
          status?: string;
          updated_at?: string;
          verified_via?: string | null;
        };
        Update: {
          amount?: number;
          amount_paise?: never;
          booking_id?: string;
          created_at?: string;
          created_by?: string;
          currency?: string;
          customer_id?: string;
          failure_code?: string | null;
          gateway?: string;
          gateway_order_id?: string | null;
          gateway_payment_id?: string | null;
          id?: string;
          idempotency_key?: string;
          instalment_id?: string | null;
          mode?: string;
          payment_mode_id?: string;
          payment_type_id?: string;
          review_reason?: string | null;
          status?: string;
          updated_at?: string;
          verified_via?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pg_transactions_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalment_state";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalments";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_payment_mode_id_fkey";
            columns: ["payment_mode_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pg_transactions_payment_type_id_fkey";
            columns: ["payment_type_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
        ];
      };
      pg_webhook_events: {
        Row: {
          event_id: string;
          event_type: string;
          gateway_order_id: string | null;
          gateway_payment_id: string | null;
          id: string;
          outcome: string;
          payload_sha256: string;
          pg_transaction_id: string | null;
          reason_code: string | null;
          received_at: string;
        };
        ComputedFields: never;
        Insert: {
          event_id: string;
          event_type: string;
          gateway_order_id?: string | null;
          gateway_payment_id?: string | null;
          id?: string;
          outcome: string;
          payload_sha256: string;
          pg_transaction_id?: string | null;
          reason_code?: string | null;
          received_at?: string;
        };
        Update: {
          event_id?: string;
          event_type?: string;
          gateway_order_id?: string | null;
          gateway_payment_id?: string | null;
          id?: string;
          outcome?: string;
          payload_sha256?: string;
          pg_transaction_id?: string | null;
          reason_code?: string | null;
          received_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pg_webhook_events_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transaction_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pg_webhook_events_pg_transaction_id_fkey";
            columns: ["pg_transaction_id"];
            referencedRelation: "pg_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      plot_status_transitions: {
        Row: {
          from_status: string;
          srs_ref: string | null;
          to_status: string;
          via: string;
        };
        ComputedFields: never;
        Insert: {
          from_status: string;
          srs_ref?: string | null;
          to_status: string;
          via: string;
        };
        Update: {
          from_status?: string;
          srs_ref?: string | null;
          to_status?: string;
          via?: string;
        };
        Relationships: [];
      };
      plots: {
        Row: {
          area: number | null;
          created_at: string;
          created_by: string | null;
          facing: string | null;
          id: string;
          is_corner: boolean;
          plot_no: string;
          premium: number | null;
          project_id: string;
          rate: number | null;
          size: string | null;
          status: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          area?: number | null;
          created_at?: string;
          created_by?: string | null;
          facing?: string | null;
          id?: string;
          is_corner?: boolean;
          plot_no: string;
          premium?: number | null;
          project_id: string;
          rate?: number | null;
          size?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          area?: number | null;
          created_at?: string;
          created_by?: string | null;
          facing?: string | null;
          id?: string;
          is_corner?: boolean;
          plot_no?: string;
          premium?: number | null;
          project_id?: string;
          rate?: number | null;
          size?: string | null;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "plots_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plots_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      project_expenses: {
        Row: {
          amount: number;
          created_at: string;
          created_by: string;
          description: string | null;
          effective_date: string | null;
          expense_date: string | null;
          expense_head_id: string;
          id: string;
          idempotency_key: string;
          project_id: string;
          status: string;
          updated_at: string | null;
          updated_by: string | null;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          created_by: string;
          description?: string | null;
          effective_date?: never;
          expense_date?: string | null;
          expense_head_id: string;
          id?: string;
          idempotency_key: string;
          project_id: string;
          status?: string;
          updated_at?: string | null;
          updated_by?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          created_by?: string;
          description?: string | null;
          effective_date?: never;
          expense_date?: string | null;
          expense_head_id?: string;
          id?: string;
          idempotency_key?: string;
          project_id?: string;
          status?: string;
          updated_at?: string | null;
          updated_by?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "project_expenses_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_expenses_expense_head_id_fkey";
            columns: ["expense_head_id"];
            referencedRelation: "master_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_expenses_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "project_expenses_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_expenses_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_expenses_voided_by_fkey";
            columns: ["voided_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      projects: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          location: string | null;
          name: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          location?: string | null;
          name: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          location?: string | null;
          name?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "projects_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "projects_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      promotion_requests: {
        Row: {
          associate_id: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          from_rank_id: string;
          id: string;
          requested_at: string;
          requested_by: string;
          status: string;
          to_rank_id: string;
        };
        ComputedFields: never;
        Insert: {
          associate_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          from_rank_id: string;
          id?: string;
          requested_at?: string;
          requested_by: string;
          status?: string;
          to_rank_id: string;
        };
        Update: {
          associate_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          from_rank_id?: string;
          id?: string;
          requested_at?: string;
          requested_by?: string;
          status?: string;
          to_rank_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promotion_requests_associate_id_fkey";
            columns: ["associate_id"];
            referencedRelation: "associates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promotion_requests_decided_by_fkey";
            columns: ["decided_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promotion_requests_from_rank_id_fkey";
            columns: ["from_rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promotion_requests_requested_by_fkey";
            columns: ["requested_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promotion_requests_to_rank_id_fkey";
            columns: ["to_rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
        ];
      };
      rank_criteria: {
        Row: {
          achieve_percent: number | null;
          active_required: number | null;
          approval_required: boolean;
          eligible_required: number | null;
          rank_id: string;
          sales_target: number | null;
          team_required: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          achieve_percent?: number | null;
          active_required?: number | null;
          approval_required?: boolean;
          eligible_required?: number | null;
          rank_id: string;
          sales_target?: number | null;
          team_required?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          achieve_percent?: number | null;
          active_required?: number | null;
          approval_required?: boolean;
          eligible_required?: number | null;
          rank_id?: string;
          sales_target?: number | null;
          team_required?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "rank_criteria_rank_id_fkey";
            columns: ["rank_id"];
            referencedRelation: "ranks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rank_criteria_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      ranks: {
        Row: {
          code: string;
          created_at: string;
          created_by: string | null;
          direct_pct: number | null;
          id: string;
          is_active: boolean;
          leadership_pct: number | null;
          level: number;
          name: string;
          review_period_months: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          created_by?: string | null;
          direct_pct?: number | null;
          id?: string;
          is_active?: boolean;
          leadership_pct?: number | null;
          level: number;
          name: string;
          review_period_months?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          created_by?: string | null;
          direct_pct?: number | null;
          id?: string;
          is_active?: boolean;
          leadership_pct?: number | null;
          level?: number;
          name?: string;
          review_period_months?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ranks_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ranks_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      rate_limit_buckets: {
        Row: {
          bucket: string;
          expires_at: string;
          hits: number;
          key_hash: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          expires_at: string;
          hits: number;
          key_hash: string;
          window_start: string;
        };
        Update: {
          bucket?: string;
          expires_at?: string;
          hits?: number;
          key_hash?: string;
          window_start?: string;
        };
        Relationships: [];
      };
      receipt_counters: {
        Row: {
          description: string | null;
          is_placeholder: boolean;
          last_seq: number;
          pad_width: number;
          prefix: string;
          scheme: string;
          series: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          is_placeholder?: boolean;
          last_seq?: number;
          pad_width: number;
          prefix: string;
          scheme: string;
          series: string;
        };
        Update: {
          description?: string | null;
          is_placeholder?: boolean;
          last_seq?: number;
          pad_width?: number;
          prefix?: string;
          scheme?: string;
          series?: string;
        };
        Relationships: [];
      };
      receipt_documents: {
        Row: {
          created_at: string;
          id: string;
          receipt_id: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          receipt_id: string;
          sha256: string;
          size_bytes: number;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          receipt_id?: string;
          sha256?: string;
          size_bytes?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "receipt_documents_receipt_id_fkey";
            columns: ["receipt_id"];
            referencedRelation: "receipts";
            referencedColumns: ["id"];
          },
        ];
      };
      receipts: {
        Row: {
          amount: number;
          booking_id: string;
          customer_id: string;
          id: string;
          issued_at: string;
          issued_by: string;
          numbering_scheme: string;
          origin: string;
          payment_id: string;
          receipt_no: string;
          receipt_seq: number;
          receipt_series: string;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          booking_id: string;
          customer_id: string;
          id?: string;
          issued_at?: string;
          issued_by: string;
          numbering_scheme: string;
          origin: string;
          payment_id: string;
          receipt_no: string;
          receipt_seq: number;
          receipt_series: string;
          snapshot: NonNullable<Json>;
        };
        Update: {
          amount?: number;
          booking_id?: string;
          customer_id?: string;
          id?: string;
          issued_at?: string;
          issued_by?: string;
          numbering_scheme?: string;
          origin?: string;
          payment_id?: string;
          receipt_no?: string;
          receipt_seq?: number;
          receipt_series?: string;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "receipts_issued_by_fkey";
            columns: ["issued_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "receipts_payment_id_booking_id_customer_id_amount_fkey";
            columns: ["payment_id", "booking_id", "customer_id", "amount"];
            referencedRelation: "payments";
            referencedColumns: ["id", "booking_id", "customer_id", "amount"];
          },
          {
            foreignKeyName: "receipts_receipt_series_fkey";
            columns: ["receipt_series"];
            referencedRelation: "receipt_counters";
            referencedColumns: ["series"];
          },
        ];
      };
      refund_payments: {
        Row: {
          amount: number;
          case_id: string;
          id: string;
          idempotency_key: string;
          paid_on: string;
          recorded_at: string;
          recorded_by: string;
          reference: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          case_id: string;
          id?: string;
          idempotency_key: string;
          paid_on: string;
          recorded_at?: string;
          recorded_by: string;
          reference?: string | null;
        };
        Update: {
          amount?: number;
          case_id?: string;
          id?: string;
          idempotency_key?: string;
          paid_on?: string;
          recorded_at?: string;
          recorded_by?: string;
          reference?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "refund_payments_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_case_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_payments_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_cases";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "refund_payments_case_id_fkey";
            columns: ["case_id"];
            referencedRelation: "cancellation_refund_summary";
            referencedColumns: ["case_id"];
          },
          {
            foreignKeyName: "refund_payments_recorded_by_fkey";
            columns: ["recorded_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      role_action_grants: {
        Row: {
          action_key: string;
          created_at: string;
          role_id: string;
        };
        ComputedFields: never;
        Insert: {
          action_key: string;
          created_at?: string;
          role_id: string;
        };
        Update: {
          action_key?: string;
          created_at?: string;
          role_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_action_grants_action_key_fkey";
            columns: ["action_key"];
            referencedRelation: "permission_actions";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "role_action_grants_role_id_fkey";
            columns: ["role_id"];
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
        ];
      };
      role_permissions: {
        Row: {
          can_add: boolean;
          can_delete: boolean;
          can_edit: boolean;
          can_view: boolean;
          created_at: string;
          data_scope: string;
          module_key: string;
          role_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          can_add?: boolean;
          can_delete?: boolean;
          can_edit?: boolean;
          can_view?: boolean;
          created_at?: string;
          data_scope?: string;
          module_key: string;
          role_id: string;
          updated_at?: string;
        };
        Update: {
          can_add?: boolean;
          can_delete?: boolean;
          can_edit?: boolean;
          can_view?: boolean;
          created_at?: string;
          data_scope?: string;
          module_key?: string;
          role_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_permissions_module_key_fkey";
            columns: ["module_key"];
            referencedRelation: "permission_modules";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey";
            columns: ["role_id"];
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
        ];
      };
      roles: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_active: boolean;
          is_system: boolean;
          name: string;
          panel: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          name: string;
          panel: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_active?: boolean;
          is_system?: boolean;
          name?: string;
          panel?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "roles_created_by_fk";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "roles_updated_by_fk";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      settings: {
        Row: {
          category: string | null;
          created_at: string;
          created_by: string | null;
          description: string | null;
          is_placeholder: boolean;
          key: string;
          updated_at: string;
          updated_by: string | null;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          is_placeholder?: boolean;
          key: string;
          updated_at?: string;
          updated_by?: string | null;
          value: NonNullable<Json>;
        };
        Update: {
          category?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          is_placeholder?: boolean;
          key?: string;
          updated_at?: string;
          updated_by?: string | null;
          value?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "settings_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settings_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      users: {
        Row: {
          created_at: string;
          created_by: string | null;
          deactivated_at: string | null;
          deactivated_by: string | null;
          failed_login_count: number;
          full_name: string;
          id: string;
          last_failed_login_at: string | null;
          last_login_at: string | null;
          locked_until: string | null;
          must_change_password: boolean;
          password_changed_at: string | null;
          role_id: string;
          status: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          failed_login_count?: number;
          full_name: string;
          id: string;
          last_failed_login_at?: string | null;
          last_login_at?: string | null;
          locked_until?: string | null;
          must_change_password?: boolean;
          password_changed_at?: string | null;
          role_id: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          failed_login_count?: number;
          full_name?: string;
          id?: string;
          last_failed_login_at?: string | null;
          last_login_at?: string | null;
          locked_until?: string | null;
          must_change_password?: boolean;
          password_changed_at?: string | null;
          role_id?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "users_created_by_fkey";
            columns: ["created_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "users_deactivated_by_fkey";
            columns: ["deactivated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "users_role_id_fkey";
            columns: ["role_id"];
            referencedRelation: "roles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "users_updated_by_fkey";
            columns: ["updated_by"];
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      booking_collect_list: {
        Row: {
          booking_id: string | null;
          collect_status: string | null;
          customer_email: string | null;
          customer_id: string | null;
          customer_name: string | null;
          customer_phone: string | null;
          is_overdue: boolean | null;
          next_due_date: string | null;
          outstanding: number | null;
          overdue_amount: number | null;
          payment_plan: string | null;
          penalty_total: number | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          total_paid: number | null;
          total_price: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_emi_amounts: {
        Row: {
          booking_id: string | null;
          customer_id: string | null;
          instalment_count: number | null;
          is_closed: boolean | null;
          next_due_date: string | null;
          overdue_amount: number | null;
          overdue_count: number | null;
          paid_amount: number | null;
          scheduled_total: number | null;
          unpaid_amount: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      booking_emi_health: {
        Row: {
          booking_id: string | null;
          colour: string | null;
          customer_id: string | null;
          instalment_count: number | null;
          missed_run: number | null;
          missed_total: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      booking_emi_list: {
        Row: {
          booking_id: string | null;
          colour: string | null;
          customer_id: string | null;
          customer_name: string | null;
          instalment_count: number | null;
          is_closed: boolean | null;
          missed_run: number | null;
          missed_total: number | null;
          next_due_date: string | null;
          overdue_amount: number | null;
          overdue_count: number | null;
          paid_amount: number | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          scheduled_total: number | null;
          unpaid_amount: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_outstanding: {
        Row: {
          booking_id: string | null;
          customer_id: string | null;
          customer_name: string | null;
          is_overdue: boolean | null;
          next_due_date: string | null;
          outstanding: number | null;
          overdue_amount: number | null;
          payment_plan: string | null;
          penalty_total: number | null;
          plot_id: string | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          status: string | null;
          total_paid: number | null;
          total_price: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customer_kyc_summary";
            referencedColumns: ["customer_id"];
          },
          {
            foreignKeyName: "bookings_customer_id_fkey";
            columns: ["customer_id"];
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plot_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plots";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      booking_payment_totals: {
        Row: {
          booking_id: string | null;
          payment_count: number | null;
          total_paid: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      cancellation_case_list: {
        Row: {
          approved_refund_amount: number | null;
          booking_id: string | null;
          booking_status_at_open: string | null;
          customer_id: string | null;
          customer_name: string | null;
          executed_at: string | null;
          id: string | null;
          initiated_at: string | null;
          last_refund_on: string | null;
          origin: string | null;
          paid_total: number | null;
          plot_id: string | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          refund_amount: number | null;
          refund_payment_count: number | null;
          refund_status: string | null;
          refunded_amount: number | null;
          remaining_amount: number | null;
          shortfall_amount: number | null;
          state: string | null;
          total_deductions: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plot_list";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cancellation_cases_plot_id_fkey";
            columns: ["plot_id"];
            referencedRelation: "plots";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      cancellation_refund_summary: {
        Row: {
          amount_paid: number | null;
          approved_refund_amount: number | null;
          booking_id: string | null;
          calculated_refund_amount: number | null;
          case_id: string | null;
          customer_id: string | null;
          refund_payment_count: number | null;
          refund_status: string | null;
          refunded_amount: number | null;
          remaining_amount: number | null;
          shortfall_amount: number | null;
          state: string | null;
          total_deductions: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "cancellation_cases_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
        ];
      };
      customer_kyc_summary: {
        Row: {
          customer_id: string | null;
          document_count: number | null;
          last_uploaded_at: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      customer_ledger: {
        Row: {
          booking_id: string | null;
          credit: number | null;
          customer_id: string | null;
          debit: number | null;
          entry_type: string | null;
          id: string | null;
          posted_at: string | null;
          source_id: string | null;
          source_type: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_entry_type_fkey";
            columns: ["entry_type"];
            referencedRelation: "ledger_entry_types";
            referencedColumns: ["entry_type"];
          },
        ];
      };
      customer_ledger_running: {
        Row: {
          booking_id: string | null;
          credit: number | null;
          customer_id: string | null;
          debit: number | null;
          entry_type: string | null;
          id: string | null;
          posted_at: string | null;
          running_balance: number | null;
          source_id: string | null;
          source_type: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "ledger_entries_entry_type_fkey";
            columns: ["entry_type"];
            referencedRelation: "ledger_entry_types";
            referencedColumns: ["entry_type"];
          },
        ];
      };
      customer_ledger_totals: {
        Row: {
          customer_id: string | null;
          entry_count: number | null;
          total_credit: number | null;
          total_debit: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      emi_instalment_state: {
        Row: {
          amount: number | null;
          booking_id: string | null;
          customer_id: string | null;
          due_date: string | null;
          id: string | null;
          is_closed: boolean | null;
          is_missed: boolean | null;
          paid_amount: number | null;
          paid_on_time: boolean | null;
          remaining_amount: number | null;
          seq: number | null;
          status: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "emi_instalments_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
        ];
      };
      pg_transaction_list: {
        Row: {
          amount: number | null;
          booking_id: string | null;
          created_at: string | null;
          currency: string | null;
          customer_id: string | null;
          customer_name: string | null;
          failure_code: string | null;
          gateway_order_id: string | null;
          gateway_payment_id: string | null;
          id: string | null;
          instalment_id: string | null;
          mode: string | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          review_reason: string | null;
          status: string | null;
          updated_at: string | null;
          verified_via: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_collect_list";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "booking_outstanding";
            referencedColumns: ["booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_booking_id_customer_id_fkey";
            columns: ["booking_id", "customer_id"];
            referencedRelation: "bookings";
            referencedColumns: ["id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalment_state";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "pg_transactions_instalment_id_booking_id_customer_id_fkey";
            columns: ["instalment_id", "booking_id", "customer_id"];
            referencedRelation: "emi_instalments";
            referencedColumns: ["id", "booking_id", "customer_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      plot_list: {
        Row: {
          area: number | null;
          created_at: string | null;
          facing: string | null;
          id: string | null;
          is_corner: boolean | null;
          plot_no: string | null;
          plot_sort_key: string | null;
          premium: number | null;
          project_id: string | null;
          rate: number | null;
          size: string | null;
          status: string | null;
          updated_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          area?: number | null;
          created_at?: string | null;
          facing?: string | null;
          id?: string | null;
          is_corner?: boolean | null;
          plot_no?: string | null;
          plot_sort_key?: never;
          premium?: number | null;
          project_id?: string | null;
          rate?: number | null;
          size?: string | null;
          status?: string | null;
          updated_at?: string | null;
        };
        Update: {
          area?: number | null;
          created_at?: string | null;
          facing?: string | null;
          id?: string | null;
          is_corner?: boolean | null;
          plot_no?: string | null;
          plot_sort_key?: never;
          premium?: number | null;
          project_id?: string | null;
          rate?: number | null;
          size?: string | null;
          status?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "plots_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      project_expense_totals: {
        Row: {
          expense_count: number | null;
          project_id: string | null;
          total_amount: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "project_expenses_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "project_plot_status_counts";
            referencedColumns: ["project_id"];
          },
          {
            foreignKeyName: "project_expenses_project_id_fkey";
            columns: ["project_id"];
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      project_plot_status_counts: {
        Row: {
          plot_count: number | null;
          project_id: string | null;
          status: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      commission_earners: {
        Args: { p_ids?: string[]; p_q?: string };
        Returns: { associate_code: string | null; full_name: string; id: string }[];
      };
      commission_totals: {
        Args: {
          p_associate?: string;
          p_from?: string;
          p_q?: string;
          p_status?: string;
          p_to?: string;
          p_type?: string;
        };
        Returns: { amount: number; lines: number; type: string }[];
      };
      collect_summary: {
        Args: { p_project?: string; p_q?: string };
        Returns: {
          billed: number;
          bookings: number;
          collected: number;
          collected_priced: number;
          n_overdue: number;
          n_paid: number;
          n_partial: number;
          n_price_not_set: number;
          n_unpaid: number;
          overdue: number;
          remaining: number;
        }[];
      };
      emi_list_due: {
        Args: { p_due_from?: string; p_due_to?: string };
        Returns: {
          booking_id: string | null;
          colour: string | null;
          customer_id: string | null;
          customer_name: string | null;
          instalment_count: number | null;
          is_closed: boolean | null;
          missed_run: number | null;
          missed_total: number | null;
          next_due_date: string | null;
          overdue_amount: number | null;
          overdue_count: number | null;
          paid_amount: number | null;
          plot_no: string | null;
          project_id: string | null;
          project_name: string | null;
          scheduled_total: number | null;
          unpaid_amount: number | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "booking_emi_list";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      outstanding_totals: {
        Args: {
          p_from?: string;
          p_project?: string;
          p_q?: string;
          p_state?: string;
          p_to?: string;
        };
        Returns: {
          bookings: number;
          outstanding: number;
          overdue_amount: number;
          overdue_bookings: number;
          price_not_set: number;
        }[];
      };
      payments_filtered_total: {
        Args: {
          p_from?: string;
          p_mode?: string;
          p_project?: string;
          p_q?: string;
          p_to?: string;
          p_type?: string;
        };
        Returns: number;
      };
      report_collected_by_project: {
        Args: { p_from?: string; p_project?: string; p_to?: string };
        Returns: {
          collected: number;
          project_id: string;
          project_name: string;
        }[];
      };
      report_expenses_by_project: {
        Args: { p_from?: string; p_project?: string; p_to?: string };
        Returns: {
          expenses: number;
          project_id: string;
          project_name: string;
        }[];
      };
      report_outstanding_summary: {
        Args: { p_project?: string; p_q?: string; p_status?: string };
        Returns: {
          bookings: number;
          outstanding: number;
          overdue_amount: number;
          total_paid: number;
          total_price: number;
        }[];
      };
      report_payout_summary: {
        Args: { p_from?: string; p_q?: string; p_status?: string; p_to?: string };
        Returns: {
          payouts: number;
          status: string;
          total: number;
        }[];
      };
      report_refunded_by_project: {
        Args: { p_from?: string; p_project?: string; p_to?: string };
        Returns: {
          project_id: string;
          project_name: string;
          refunded: number;
        }[];
      };
      rpc_add_project_expense: {
        Args: {
          p_amount: number;
          p_description?: string;
          p_expense_date?: string;
          p_expense_head_id: string;
          p_idempotency_key: string;
          p_project_id: string;
        };
        Returns: Json;
      };
      rpc_apply_gateway_event: {
        Args: {
          p_amount_paise: number;
          p_currency: string;
          p_event_id: string;
          p_event_type: string;
          p_failure_code: string;
          p_order_id: string;
          p_outcome: string;
          p_paid_at: string;
          p_payload_sha256: string;
          p_payment_id: string;
          p_verified_via: string;
        };
        Returns: Json;
      };
      rpc_approve_cancellation_case: {
        Args: { p_case_id: string; p_remark?: string };
        Returns: Json;
      };
      rpc_archive_notification: { Args: { p_archive?: boolean; p_id: string }; Returns: Json };
      rpc_assignable_roles: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          panel: string;
        }[];
      };
      rpc_attach_gateway_order: { Args: { p_id: string; p_order_id: string }; Returns: Json };
      rpc_audit_document_access: {
        Args: {
          p_actor: string;
          p_customer_id: string;
          p_document_id: string;
          p_ip: unknown;
          p_ua: string;
        };
        Returns: undefined;
      };
      rpc_audit_export: {
        Args: {
          p_actor: string;
          p_export: string;
          p_format: string;
          p_ip: unknown;
          p_rows: number;
          p_ua: string;
        };
        Returns: undefined;
      };
      rpc_audit_gateway_test: {
        Args: { p_actor: string; p_adapter: string; p_ip: unknown; p_ok: boolean; p_ua: string };
        Returns: undefined;
      };
      rpc_audit_pg_recheck: {
        Args: { p_actor: string; p_pg_transaction_id: string; p_result: string };
        Returns: undefined;
      };
      rpc_audit_receipt_access: {
        Args: { p_actor: string; p_ip: unknown; p_receipt_id: string; p_ua: string };
        Returns: undefined;
      };
      rpc_auth_audit_event: {
        Args: {
          p_action: string;
          p_actor: string;
          p_ip: unknown;
          p_login: string;
          p_meta: Json;
          p_outcome: string;
          p_ua: string;
        };
        Returns: undefined;
      };
      rpc_auth_complete_password_change: {
        Args: { p_ip: unknown; p_ua: string; p_user_uuid: string };
        Returns: undefined;
      };
      rpc_auth_login_precheck: {
        Args: { p_user_id: string };
        Returns: {
          locked: boolean;
          role_active: boolean;
          status: string;
          user_uuid: string;
        }[];
      };
      rpc_auth_mark_password_reset: {
        Args: { p_actor: string; p_ip: unknown; p_target: string; p_ua: string };
        Returns: undefined;
      };
      rpc_auth_record_failure: {
        Args: {
          p_ip: unknown;
          p_login: string;
          p_reason: string;
          p_ua: string;
          p_user_uuid: string;
        };
        Returns: Json;
      };
      rpc_auth_record_success: {
        Args: { p_ip: unknown; p_ua: string; p_user_uuid: string };
        Returns: Json;
      };
      rpc_auth_unlock_user: {
        Args: { p_actor: string; p_ip: unknown; p_target: string; p_ua: string };
        Returns: boolean;
      };
      rpc_can_decide_join: { Args: { p_id: string }; Returns: boolean };
      rpc_cancel_and_release: { Args: { p_case_id: string }; Returns: Json };
      rpc_career_progress: { Args: { p_associate: string }; Returns: Json };
      rpc_check_sponsor_code: { Args: { p_code: string }; Returns: boolean };
      rpc_complete_booking: { Args: { p_booking_id: string }; Returns: Json };
      rpc_complete_onboarding: { Args: { p: Json; p_user: string }; Returns: Json };
      rpc_confirm_booking: {
        Args: { p_booking_id: string; p_discount: number; p_plan: string; p_rate: number };
        Returns: undefined;
      };
      rpc_create_associate: {
        Args: {
          p_email?: string;
          p_full_name: string;
          p_gst: string;
          p_idempotency_key: string;
          p_joining_date: string;
          p_mobile?: string;
          p_rank_id: string;
          p_sponsor_id?: string;
        };
        Returns: Json;
      };
      rpc_create_emi_schedule: {
        Args: { p_booking_id: string; p_customer_id: string; p_instalments: Json };
        Returns: Json;
      };
      rpc_create_gateway_order: {
        Args: {
          p_amount: number;
          p_booking_id: string;
          p_customer_id: string;
          p_idempotency_key: string;
          p_instalment_id?: string;
          p_payment_mode_id: string;
          p_payment_type_id: string;
        };
        Returns: Json;
      };
      rpc_create_investment: {
        Args: {
          p_amount: number;
          p_email: string;
          p_full_name: string;
          p_idempotency_key: string;
          p_mobile: string;
          p_note: string;
          p_project_id: string;
          p_sponsor_code: string;
        };
        Returns: Json;
      };
      rpc_create_own_gateway_order: {
        Args: {
          p_amount: number;
          p_booking_id: string;
          p_customer_id: string;
          p_idempotency_key: string;
          p_instalment_id?: string;
          p_payment_mode_id: string;
          p_payment_type_id: string;
        };
        Returns: Json;
      };
      rpc_deactivate_associate: { Args: { p_id: string }; Returns: Json };
      rpc_decide_emi_red: {
        Args: { p_decision: string; p_remark: string; p_request_id: string };
        Returns: Json;
      };
      rpc_decide_join: {
        Args: { p_approve: boolean; p_id: string; p_reason?: string };
        Returns: Json;
      };
      rpc_decide_promotion: {
        Args: { p_approve: boolean; p_note?: string; p_request: string };
        Returns: Json;
      };
      rpc_edit_project_expense: {
        Args: {
          p_amount: number;
          p_description: string;
          p_expense_date: string;
          p_expense_head_id: string;
          p_id: string;
        };
        Returns: Json;
      };
      rpc_gateway_note_checkout: { Args: { p_order_id: string }; Returns: Json };
      rpc_gateway_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_generate_payouts: { Args: { p_associate_id?: string }; Returns: Json };
      rpc_issue_receipt: { Args: { p_payment_id: string }; Returns: Json };
      rpc_join_associate: {
        Args: { p_email: string; p_full_name: string; p_mobile: string; p_sponsor_code: string };
        Returns: Json;
      };
      rpc_join_associate_v2: {
        Args: {
          p_auth_id: string;
          p_city: string;
          p_date_of_birth: string;
          p_email: string;
          p_full_name: string;
          p_login_id: string;
          p_mobile: string;
          p_sponsor_code: string;
          p_state: string;
        };
        Returns: Json;
      };
      rpc_mark_all_notifications_read: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_mark_notification_read: { Args: { p_id: string }; Returns: Json };
      rpc_my_referrals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          invested_on: string;
          investment_id: string;
          investor_name: string;
          payment_status: string;
        }[];
      };
      rpc_open_cancellation_case: {
        Args: {
          p_booking_id: string;
          p_commission_amount: number;
          p_commission_reason: string;
          p_fees: Json;
          p_gst_amount: number;
          p_gst_applicable: boolean;
          p_gst_base_amount: number;
          p_gst_rate: number;
          p_idempotency_key: string;
          p_others: Json;
          p_reason: string;
          p_red_approval_id: string;
        };
        Returns: Json;
      };
      rpc_payout_approve: { Args: { p_id: string }; Returns: Json };
      rpc_payout_paid: {
        Args: { p_id: string; p_paid_on: string; p_reference: string };
        Returns: Json;
      };
      rpc_payout_payable: { Args: { p_id: string }; Returns: Json };
      rpc_payout_reject: { Args: { p_id: string; p_reason: string }; Returns: Json };
      rpc_payout_verify: { Args: { p_id: string }; Returns: Json };
      rpc_penalty_settings: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_process_promotion: { Args: { p_associate: string }; Returns: Json };
      rpc_rate_limit_hit: {
        Args: {
          p_bucket: string;
          p_key_hash: string;
          p_limit: number;
          p_now?: string;
          p_window_seconds: number;
        };
        Returns: Json;
      };
      rpc_reconcile_pg_transaction: {
        Args: { p_note: string; p_transaction_id: string };
        Returns: Json;
      };
      rpc_record_payment: {
        Args: {
          p_amount: number;
          p_booking_id: string;
          p_customer_id: string;
          p_idempotency_key: string;
          p_instalment_id?: string;
          p_payment_date: string;
          p_payment_mode_id: string;
          p_payment_type_id: string;
          p_txn_ref: string;
        };
        Returns: Json;
      };
      rpc_record_refund_payment: {
        Args: {
          p_amount: number;
          p_case_id: string;
          p_idempotency_key: string;
          p_paid_on: string;
          p_reference: string;
        };
        Returns: Json;
      };
      rpc_register_receipt_document: {
        Args: { p_path: string; p_receipt_id: string; p_sha256: string; p_size: number };
        Returns: Json;
      };
      rpc_release_reservation: { Args: { p_booking_id: string }; Returns: undefined };
      rpc_replace_role_permissions: {
        Args: { p_actions: string[]; p_grid: Json; p_role_id: string };
        Returns: undefined;
      };
      rpc_reserve_plot: {
        Args: { p_associate_id?: string; p_customer_id: string; p_plot_id: string };
        Returns: string;
      };
      rpc_reverse_payment: { Args: { p_payment_id: string; p_reason: string }; Returns: Json };
      rpc_run_emi_daily_check: { Args: { p_as_of?: string }; Returns: Json };
      rpc_save_onboarding_document: {
        Args: {
          p_content_type: string;
          p_document_type_id: string;
          p_filename: string;
          p_sha256: string;
          p_size: number;
          p_storage_path: string;
          p_user: string;
        };
        Returns: Json;
      };
      rpc_schedule_emi_daily_check: { Args: Record<PropertyKey, never>; Returns: string };
      rpc_set_associate_identity: {
        Args: { p_aadhaar: string; p_id: string; p_pan: string; p_profession: string };
        Returns: Json;
      };
      rpc_set_associate_login: { Args: { p_id: string; p_user_id: string }; Returns: Json };
      rpc_set_booking_associate: {
        Args: { p_associate_id: string; p_booking_id: string };
        Returns: Json;
      };
      rpc_set_investor_login: { Args: { p_id: string; p_user_id: string }; Returns: Json };
      rpc_set_user_status: { Args: { p_status: string; p_target: string }; Returns: undefined };
      rpc_update_associate: {
        Args: {
          p_email?: string;
          p_full_name: string;
          p_gst: string;
          p_id: string;
          p_joining_date: string;
          p_mobile?: string;
        };
        Returns: Json;
      };
      rpc_update_commission_setting: { Args: { p_key: string; p_value: number }; Returns: Json };
      rpc_update_gateway_settings: {
        Args: { p_enabled: boolean; p_live_configuration_present?: boolean; p_mode: string };
        Returns: Json;
      };
      rpc_update_penalty_settings: {
        Args: { p_enabled: boolean; p_grace_days: number; p_rule_type: string; p_value: number };
        Returns: Json;
      };
      rpc_update_rank_rules: {
        Args: {
          p_achieve_percent: number;
          p_active_required: number;
          p_direct_pct: number;
          p_eligible_required: number;
          p_leadership_pct: number;
          p_rank_id: string;
          p_review_months: number;
          p_sales_target: number;
          p_team_required: number;
        };
        Returns: Json;
      };
      rpc_update_security_settings: {
        Args: {
          p_lockout_confirmed?: boolean;
          p_lockout_minutes: number;
          p_max_failed_logins: number;
          p_password_min_length: number;
          p_session_timeout_minutes: number;
        };
        Returns: undefined;
      };
      rpc_verify_investment: { Args: { p_id: string; p_reference: string }; Returns: Json };
      rpc_void_project_expense: { Args: { p_id: string; p_reason: string }; Returns: Json };
      rpc_withdraw_cancellation_case: {
        Args: { p_case_id: string; p_reason: string };
        Returns: Json;
      };
      sales_booking_groups: {
        Args: { p_from?: string; p_project?: string; p_to?: string };
        Returns: {
          associate_id: string;
          project_id: string;
          project_name: string;
          sale_count: number;
          sale_value: number;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
