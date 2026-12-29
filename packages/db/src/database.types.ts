export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_staff_id: string | null
          after: Json | null
          approver_staff_id: string | null
          before: Json | null
          created_at: string
          entity: string
          entity_id: string | null
          id: number
          ip: unknown
          reason: string | null
        }
        Insert: {
          action: string
          actor_staff_id?: string | null
          after?: Json | null
          approver_staff_id?: string | null
          before?: Json | null
          created_at?: string
          entity: string
          entity_id?: string | null
          id?: never
          ip?: unknown
          reason?: string | null
        }
        Update: {
          action?: string
          actor_staff_id?: string | null
          after?: Json | null
          approver_staff_id?: string | null
          before?: Json | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          id?: never
          ip?: unknown
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_staff_id_fkey"
            columns: ["actor_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_approver_staff_id_fkey"
            columns: ["approver_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_blocks: {
        Row: {
          created_at: string
          day_of_week: number | null
          end_time: string
          from_date: string | null
          id: string
          note: string | null
          on_date: string | null
          resource_type_id: string | null
          start_time: string
          until_date: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          day_of_week?: number | null
          end_time: string
          from_date?: string | null
          id?: string
          note?: string | null
          on_date?: string | null
          resource_type_id?: string | null
          start_time: string
          until_date?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          day_of_week?: number | null
          end_time?: string
          from_date?: string | null
          id?: string
          note?: string | null
          on_date?: string | null
          resource_type_id?: string | null
          start_time?: string
          until_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_blocks_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          cancel_reason: string | null
          cancel_token_hash: string | null
          cancelled_at: string | null
          cancelled_by_staff_id: string | null
          created_at: string
          customer_id: string
          experience_id: string | null
          free_minutes_used: number
          group_lead_id: string | null
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          move_count: number
          party_size: number
          period: unknown
          pricing_snapshot: Json | null
          ref: string
          referral_code_id: string | null
          refund_cents: number | null
          resource_id: string
          sim_setup: Json | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          updated_at: string
        }
        Insert: {
          cancel_reason?: string | null
          cancel_token_hash?: string | null
          cancelled_at?: string | null
          cancelled_by_staff_id?: string | null
          created_at?: string
          customer_id: string
          experience_id?: string | null
          free_minutes_used?: number
          group_lead_id?: string | null
          gst_cents?: number | null
          hold_expires_at?: string | null
          id?: string
          member_id?: string | null
          move_count?: number
          party_size?: number
          period: unknown
          pricing_snapshot?: Json | null
          ref?: string
          referral_code_id?: string | null
          refund_cents?: number | null
          resource_id: string
          sim_setup?: Json | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          total_cents?: number | null
          updated_at?: string
        }
        Update: {
          cancel_reason?: string | null
          cancel_token_hash?: string | null
          cancelled_at?: string | null
          cancelled_by_staff_id?: string | null
          created_at?: string
          customer_id?: string
          experience_id?: string | null
          free_minutes_used?: number
          group_lead_id?: string | null
          gst_cents?: number | null
          hold_expires_at?: string | null
          id?: string
          member_id?: string | null
          move_count?: number
          party_size?: number
          period?: unknown
          pricing_snapshot?: Json | null
          ref?: string
          referral_code_id?: string | null
          refund_cents?: number | null
          resource_id?: string
          sim_setup?: Json | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          total_cents?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_cancelled_by_staff_id_fkey"
            columns: ["cancelled_by_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_group_lead_id_fkey"
            columns: ["group_lead_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_balances"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "bookings_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_referral_code_id_fkey"
            columns: ["referral_code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movements: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          kind: string
          payment_id: string | null
          reason: string | null
          refund_id: string | null
          shift_id: string
          staff_id: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          kind: string
          payment_id?: string | null
          reason?: string | null
          refund_id?: string | null
          shift_id: string
          staff_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          kind?: string
          payment_id?: string | null
          reason?: string | null
          refund_id?: string | null
          shift_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "refunds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          auth_user_id: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          phone: string | null
          stripe_customer_id: string | null
          updated_at: string
        }
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          stripe_customer_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      email_log: {
        Row: {
          attachments: Json | null
          attempts: number
          body: string | null
          created_at: string
          entity: string | null
          entity_id: string | null
          error: string | null
          id: string
          next_attempt_at: string | null
          provider_id: string | null
          status: string
          subject: string | null
          template: string
          to_address: string
          updated_at: string
        }
        Insert: {
          attachments?: Json | null
          attempts?: number
          body?: string | null
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          error?: string | null
          id?: string
          next_attempt_at?: string | null
          provider_id?: string | null
          status?: string
          subject?: string | null
          template: string
          to_address: string
          updated_at?: string
        }
        Update: {
          attachments?: Json | null
          attempts?: number
          body?: string | null
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          error?: string | null
          id?: string
          next_attempt_at?: string | null
          provider_id?: string | null
          status?: string
          subject?: string | null
          template?: string
          to_address?: string
          updated_at?: string
        }
        Relationships: []
      }
      experience_member_prices: {
        Row: {
          created_at: string
          experience_id: string
          id: string
          price_cents: number
          tier_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          experience_id: string
          id?: string
          price_cents: number
          tier_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          experience_id?: string
          id?: string
          price_cents?: number
          tier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "experience_member_prices_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "experience_member_prices_tier_id_fkey"
            columns: ["tier_id"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      experience_promos: {
        Row: {
          active: boolean
          claimed: boolean
          created_at: string
          days_of_week: number[]
          end_time: string
          experience_id: string
          id: string
          name: string
          price_cents: number
          sort: number
          start_time: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          claimed?: boolean
          created_at?: string
          days_of_week: number[]
          end_time: string
          experience_id: string
          id?: string
          name: string
          price_cents: number
          sort?: number
          start_time: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          claimed?: boolean
          created_at?: string
          days_of_week?: number[]
          end_time?: string
          experience_id?: string
          id?: string
          name?: string
          price_cents?: number
          sort?: number
          start_time?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "experience_promos_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
        ]
      }
      experiences: {
        Row: {
          active: boolean
          at_counter: boolean
          badges: string[]
          bullets: string[]
          button_label: string | null
          created_at: string
          extendable: boolean
          id: string
          key: string
          minutes: number
          name: string
          online: boolean
          price_cents: number
          resource_type_id: string
          sort: number
          tagline: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          at_counter?: boolean
          badges?: string[]
          bullets?: string[]
          button_label?: string | null
          created_at?: string
          extendable?: boolean
          id?: string
          key: string
          minutes: number
          name: string
          online?: boolean
          price_cents: number
          resource_type_id: string
          sort?: number
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          at_counter?: boolean
          badges?: string[]
          bullets?: string[]
          button_label?: string | null
          created_at?: string
          extendable?: boolean
          id?: string
          key?: string
          minutes?: number
          name?: string
          online?: boolean
          price_cents?: number
          resource_type_id?: string
          sort?: number
          tagline?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "experiences_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      game_cars: {
        Row: {
          active: boolean
          created_at: string
          game_id: string
          id: string
          name: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          game_id: string
          id?: string
          name: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          game_id?: string
          id?: string
          name?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_cars_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_tracks: {
        Row: {
          active: boolean
          created_at: string
          game_id: string
          id: string
          name: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          game_id: string
          id?: string
          name: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          game_id?: string
          id?: string
          name?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_tracks_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          resource_type_id: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          resource_type_id: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          resource_type_id?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "games_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_card_order_items: {
        Row: {
          id: string
          minutes: number
          name: string
          order_id: string
          product_id: string
          quantity: number
          unit_price_cents: number
        }
        Insert: {
          id?: string
          minutes: number
          name: string
          order_id: string
          product_id: string
          quantity: number
          unit_price_cents: number
        }
        Update: {
          id?: string
          minutes?: number
          name?: string
          order_id?: string
          product_id?: string
          quantity?: number
          unit_price_cents?: number
        }
        Relationships: [
          {
            foreignKeyName: "gift_card_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "gift_card_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_card_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "gift_card_products"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_card_orders: {
        Row: {
          address_line1: string
          address_line2: string | null
          buyer_email: string
          buyer_name: string
          buyer_phone: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          gst_cents: number
          hold_expires_at: string | null
          id: string
          items_cents: number
          paid_at: string | null
          postcode: string
          posted_at: string | null
          posted_by: string | null
          recipient_name: string
          ref: string
          shipping_cents: number
          shipping_source: string
          state: string
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          suburb: string
          token_hash: string
          total_cents: number
          tracking_number: string | null
          updated_at: string
        }
        Insert: {
          address_line1: string
          address_line2?: string | null
          buyer_email: string
          buyer_name: string
          buyer_phone?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          gst_cents: number
          hold_expires_at?: string | null
          id?: string
          items_cents: number
          paid_at?: string | null
          postcode: string
          posted_at?: string | null
          posted_by?: string | null
          recipient_name: string
          ref?: string
          shipping_cents: number
          shipping_source: string
          state: string
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          suburb: string
          token_hash: string
          total_cents: number
          tracking_number?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string
          address_line2?: string | null
          buyer_email?: string
          buyer_name?: string
          buyer_phone?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          gst_cents?: number
          hold_expires_at?: string | null
          id?: string
          items_cents?: number
          paid_at?: string | null
          postcode?: string
          posted_at?: string | null
          posted_by?: string | null
          recipient_name?: string
          ref?: string
          shipping_cents?: number
          shipping_source?: string
          state?: string
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          suburb?: string
          token_hash?: string
          total_cents?: number
          tracking_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gift_card_orders_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_card_orders_posted_by_fkey"
            columns: ["posted_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_card_products: {
        Row: {
          active: boolean
          created_at: string
          follow_session_price: boolean
          id: string
          minutes: number
          name: string
          price_cents: number
          resource_type_id: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          follow_session_price?: boolean
          id?: string
          minutes: number
          name: string
          price_cents: number
          resource_type_id: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          follow_session_price?: boolean
          id?: string
          minutes?: number
          name?: string
          price_cents?: number
          resource_type_id?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "gift_card_products_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      happy_hours: {
        Row: {
          active: boolean
          created_at: string
          days_of_week: number[]
          discount_bp: number
          end_time: string
          id: string
          name: string
          resource_type_ids: string[] | null
          start_time: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          days_of_week: number[]
          discount_bp: number
          end_time: string
          id?: string
          name: string
          resource_type_ids?: string[] | null
          start_time: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          days_of_week?: number[]
          discount_bp?: number
          end_time?: string
          id?: string
          name?: string
          resource_type_ids?: string[] | null
          start_time?: string
          updated_at?: string
        }
        Relationships: []
      }
      member_balance_ledger: {
        Row: {
          actor_staff_id: string | null
          booking_id: string | null
          created_at: string
          delta_minutes: number
          id: string
          kind: string
          member_id: string
          payment_id: string | null
          reason: string | null
          session_id: string | null
          stripe_invoice_id: string | null
        }
        Insert: {
          actor_staff_id?: string | null
          booking_id?: string | null
          created_at?: string
          delta_minutes: number
          id?: string
          kind: string
          member_id: string
          payment_id?: string | null
          reason?: string | null
          session_id?: string | null
          stripe_invoice_id?: string | null
        }
        Update: {
          actor_staff_id?: string | null
          booking_id?: string | null
          created_at?: string
          delta_minutes?: number
          id?: string
          kind?: string
          member_id?: string
          payment_id?: string | null
          reason?: string | null
          session_id?: string | null
          stripe_invoice_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_balance_ledger_actor_staff_id_fkey"
            columns: ["actor_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_balance_ledger_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_balance_ledger_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_balances"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "member_balance_ledger_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_balance_ledger_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_balance_ledger_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          created_at: string
          current_period_end: string | null
          customer_id: string
          ended_at: string | null
          id: string
          member_no: string
          pending_tier_id: string | null
          qr_token_hash: string | null
          qr_version: number
          status: string
          stripe_subscription_id: string | null
          term_ends_at: string | null
          tier_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          current_period_end?: string | null
          customer_id: string
          ended_at?: string | null
          id?: string
          member_no?: string
          pending_tier_id?: string | null
          qr_token_hash?: string | null
          qr_version?: number
          status?: string
          stripe_subscription_id?: string | null
          term_ends_at?: string | null
          tier_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          customer_id?: string
          ended_at?: string | null
          id?: string
          member_no?: string
          pending_tier_id?: string | null
          qr_token_hash?: string | null
          qr_version?: number
          status?: string
          stripe_subscription_id?: string | null
          term_ends_at?: string | null
          tier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_pending_tier_id_fkey"
            columns: ["pending_tier_id"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_tier_id_fkey"
            columns: ["tier_id"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      membership_tiers: {
        Row: {
          active: boolean
          created_at: string
          discount_bp: number
          hours_only: boolean
          id: string
          max_balance_minutes: number
          monthly_free_minutes: number
          monthly_free_tournaments: number
          monthly_price_cents: number
          name: string
          perks: string[]
          sort: number
          stripe_price_id: string | null
          stripe_product_id: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          discount_bp: number
          hours_only?: boolean
          id?: string
          max_balance_minutes: number
          monthly_free_minutes: number
          monthly_free_tournaments?: number
          monthly_price_cents: number
          name: string
          perks?: string[]
          sort?: number
          stripe_price_id?: string | null
          stripe_product_id?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          discount_bp?: number
          hours_only?: boolean
          id?: string
          max_balance_minutes?: number
          monthly_free_minutes?: number
          monthly_free_tournaments?: number
          monthly_price_cents?: number
          name?: string
          perks?: string[]
          sort?: number
          stripe_price_id?: string | null
          stripe_product_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      opening_hours: {
        Row: {
          close_time: string
          closed: boolean
          created_at: string
          day_of_week: number
          open_time: string
          updated_at: string
        }
        Insert: {
          close_time: string
          closed?: boolean
          created_at?: string
          day_of_week: number
          open_time: string
          updated_at?: string
        }
        Update: {
          close_time?: string
          closed?: boolean
          created_at?: string
          day_of_week?: number
          open_time?: string
          updated_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_cents: number
          booking_id: string | null
          created_at: string
          external_ref: string | null
          gift_card_order_id: string | null
          gst_cents: number
          id: string
          member_id: string | null
          method: string
          receipt_no: number
          session_id: string | null
          shift_id: string | null
          staff_id: string | null
          tournament_entry_id: string | null
        }
        Insert: {
          amount_cents: number
          booking_id?: string | null
          created_at?: string
          external_ref?: string | null
          gift_card_order_id?: string | null
          gst_cents: number
          id?: string
          member_id?: string | null
          method: string
          receipt_no?: never
          session_id?: string | null
          shift_id?: string | null
          staff_id?: string | null
          tournament_entry_id?: string | null
        }
        Update: {
          amount_cents?: number
          booking_id?: string | null
          created_at?: string
          external_ref?: string | null
          gift_card_order_id?: string | null
          gst_cents?: number
          id?: string
          member_id?: string | null
          method?: string
          receipt_no?: never
          session_id?: string | null
          shift_id?: string | null
          staff_id?: string | null
          tournament_entry_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_gift_card_order_id_fkey"
            columns: ["gift_card_order_id"]
            isOneToOne: true
            referencedRelation: "gift_card_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_balances"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "payments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_tournament_entry_id_fkey"
            columns: ["tournament_entry_id"]
            isOneToOne: false
            referencedRelation: "tournament_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      price_overrides: {
        Row: {
          approved_by: string
          created_at: string
          id: string
          new_cents: number
          original_cents: number
          reason: string
          requested_by: string
          session_id: string
        }
        Insert: {
          approved_by: string
          created_at?: string
          id?: string
          new_cents: number
          original_cents: number
          reason: string
          requested_by: string
          session_id: string
        }
        Update: {
          approved_by?: string
          created_at?: string
          id?: string
          new_cents?: number
          original_cents?: number
          reason?: string
          requested_by?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_overrides_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_overrides_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_overrides_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_bands: {
        Row: {
          active: boolean
          created_at: string
          days_of_week: number[]
          end_time: string
          id: string
          rate_cents: number
          resource_type_id: string
          start_time: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          days_of_week: number[]
          end_time: string
          id?: string
          rate_cents: number
          resource_type_id: string
          start_time: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          days_of_week?: number[]
          end_time?: string
          id?: string
          rate_cents?: number
          resource_type_id?: string
          start_time?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_bands_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          hits: number
          key: string
          window_start: string
        }
        Insert: {
          hits: number
          key: string
          window_start: string
        }
        Update: {
          hits?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          activated_at: string | null
          activated_by: string | null
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          discount_type: string
          discount_value: number
          gift_minutes: number | null
          gift_order_id: string | null
          gift_product_id: string | null
          id: string
          kind: string
          max_uses: number
          updated_at: string
          uses_count: number
          valid_until: string | null
        }
        Insert: {
          activated_at?: string | null
          activated_by?: string | null
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          discount_type: string
          discount_value: number
          gift_minutes?: number | null
          gift_order_id?: string | null
          gift_product_id?: string | null
          id?: string
          kind?: string
          max_uses: number
          updated_at?: string
          uses_count?: number
          valid_until?: string | null
        }
        Update: {
          activated_at?: string | null
          activated_by?: string | null
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          discount_type?: string
          discount_value?: number
          gift_minutes?: number | null
          gift_order_id?: string | null
          gift_product_id?: string | null
          id?: string
          kind?: string
          max_uses?: number
          updated_at?: string
          uses_count?: number
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_codes_activated_by_fkey"
            columns: ["activated_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_gift_order_id_fkey"
            columns: ["gift_order_id"]
            isOneToOne: false
            referencedRelation: "gift_card_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_codes_gift_product_id_fkey"
            columns: ["gift_product_id"]
            isOneToOne: false
            referencedRelation: "gift_card_products"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_redemptions: {
        Row: {
          booking_id: string | null
          code_id: string
          created_at: string
          discount_cents: number
          id: string
          session_id: string | null
        }
        Insert: {
          booking_id?: string | null
          code_id: string
          created_at?: string
          discount_cents: number
          id?: string
          session_id?: string | null
        }
        Update: {
          booking_id?: string | null
          code_id?: string
          created_at?: string
          discount_cents?: number
          id?: string
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_redemptions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_redemptions_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_redemptions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          payment_id: string
          reason: string
          shift_id: string | null
          staff_id: string | null
          stripe_refund_id: string | null
        }
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          payment_id: string
          reason: string
          shift_id?: string | null
          staff_id?: string | null
          stripe_refund_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          payment_id?: string
          reason?: string
          shift_id?: string | null
          staff_id?: string | null
          stripe_refund_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_types: {
        Row: {
          active: boolean
          base_rate_cents: number
          created_at: string
          id: string
          key: string
          min_minutes: number
          name: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          base_rate_cents: number
          created_at?: string
          id?: string
          key: string
          min_minutes: number
          name: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          base_rate_cents?: number
          created_at?: string
          id?: string
          key?: string
          min_minutes?: number
          name?: string
          sort?: number
          updated_at?: string
        }
        Relationships: []
      }
      resources: {
        Row: {
          active: boolean
          created_at: string
          id: string
          label: string
          resource_type_id: string
          sort: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          label: string
          resource_type_id: string
          sort?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          label?: string
          resource_type_id?: string
          sort?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "resources_resource_type_id_fkey"
            columns: ["resource_type_id"]
            isOneToOne: false
            referencedRelation: "resource_types"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          booking_id: string | null
          closed_at: string | null
          closed_by: string | null
          closed_in_shift_id: string | null
          created_at: string
          experience_id: string | null
          free_minutes_used: number
          gst_cents: number | null
          id: string
          kind: string
          member_id: string | null
          opened_at: string
          opened_by: string
          package_ends_at: string | null
          package_pay_at_end: boolean
          pricing_snapshot: Json | null
          referral_code_id: string | null
          resource_id: string
          status: string
          total_cents: number | null
          updated_at: string
          void_reason: string | null
        }
        Insert: {
          booking_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_in_shift_id?: string | null
          created_at?: string
          experience_id?: string | null
          free_minutes_used?: number
          gst_cents?: number | null
          id?: string
          kind: string
          member_id?: string | null
          opened_at: string
          opened_by: string
          package_ends_at?: string | null
          package_pay_at_end?: boolean
          pricing_snapshot?: Json | null
          referral_code_id?: string | null
          resource_id: string
          status?: string
          total_cents?: number | null
          updated_at?: string
          void_reason?: string | null
        }
        Update: {
          booking_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closed_in_shift_id?: string | null
          created_at?: string
          experience_id?: string | null
          free_minutes_used?: number
          gst_cents?: number | null
          id?: string
          kind?: string
          member_id?: string | null
          opened_at?: string
          opened_by?: string
          package_ends_at?: string | null
          package_pay_at_end?: boolean
          pricing_snapshot?: Json | null
          referral_code_id?: string | null
          resource_id?: string
          status?: string
          total_cents?: number | null
          updated_at?: string
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sessions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_closed_in_shift_id_fkey"
            columns: ["closed_in_shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_balances"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "sessions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_referral_code_id_fkey"
            columns: ["referral_code_id"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          card_variance_cents: number | null
          cash_variance_cents: number | null
          closed_at: string | null
          closed_by: string | null
          counted_cash_cents: number | null
          created_at: string
          expected_cash_cents: number | null
          flagged: boolean
          id: string
          opened_at: string
          opening_float_cents: number
          pos_card_total_cents: number | null
          staff_id: string
          terminal_card_total_cents: number | null
          updated_at: string
        }
        Insert: {
          card_variance_cents?: number | null
          cash_variance_cents?: number | null
          closed_at?: string | null
          closed_by?: string | null
          counted_cash_cents?: number | null
          created_at?: string
          expected_cash_cents?: number | null
          flagged?: boolean
          id?: string
          opened_at?: string
          opening_float_cents: number
          pos_card_total_cents?: number | null
          staff_id: string
          terminal_card_total_cents?: number | null
          updated_at?: string
        }
        Update: {
          card_variance_cents?: number | null
          cash_variance_cents?: number | null
          closed_at?: string | null
          closed_by?: string | null
          counted_cash_cents?: number | null
          created_at?: string
          expected_cash_cents?: number | null
          flagged?: boolean
          id?: string
          opened_at?: string
          opening_float_cents?: number
          pos_card_total_cents?: number | null
          staff_id?: string
          terminal_card_total_cents?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      site_events: {
        Row: {
          active: boolean
          as_banner: boolean
          as_popup: boolean
          body: string | null
          created_at: string
          cta_label: string | null
          cta_url: string | null
          detail: string | null
          id: string
          show_from: string | null
          show_until: string | null
          sort: number
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          as_banner?: boolean
          as_popup?: boolean
          body?: string | null
          created_at?: string
          cta_label?: string | null
          cta_url?: string | null
          detail?: string | null
          id?: string
          show_from?: string | null
          show_until?: string | null
          sort?: number
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          as_banner?: boolean
          as_popup?: boolean
          body?: string | null
          created_at?: string
          cta_label?: string | null
          cta_url?: string | null
          detail?: string | null
          id?: string
          show_from?: string | null
          show_until?: string | null
          sort?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      site_tiles: {
        Row: {
          active: boolean
          created_at: string
          id: string
          image_path: string | null
          section: string
          sort: number
          title: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          image_path?: string | null
          section: string
          sort?: number
          title: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          image_path?: string | null
          section?: string
          sort?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      staff: {
        Row: {
          active: boolean
          auth_user_id: string
          created_at: string
          display_name: string
          id: string
          pin_failed_count: number
          pin_hash: string
          pin_locked_until: string | null
          role: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          auth_user_id: string
          created_at?: string
          display_name: string
          id?: string
          pin_failed_count?: number
          pin_hash: string
          pin_locked_until?: string | null
          role: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          auth_user_id?: string
          created_at?: string
          display_name?: string
          id?: string
          pin_failed_count?: number
          pin_hash?: string
          pin_locked_until?: string | null
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      stripe_events: {
        Row: {
          id: string
          payload: Json
          processed_at: string | null
          received_at: string
          type: string
        }
        Insert: {
          id: string
          payload: Json
          processed_at?: string | null
          received_at?: string
          type: string
        }
        Update: {
          id?: string
          payload?: Json
          processed_at?: string | null
          received_at?: string
          type?: string
        }
        Relationships: []
      }
      tier_prices: {
        Row: {
          amount_cents: number
          created_at: string
          effective_from: string
          id: string
          stripe_price_id: string | null
          tier_id: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          effective_from?: string
          id?: string
          stripe_price_id?: string | null
          tier_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          effective_from?: string
          id?: string
          stripe_price_id?: string | null
          tier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tier_prices_tier_id_fkey"
            columns: ["tier_id"]
            isOneToOne: false
            referencedRelation: "membership_tiers"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_entries: {
        Row: {
          cancel_token_hash: string | null
          cancelled_at: string | null
          created_at: string
          customer_id: string
          free_entry: boolean
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          pricing_snapshot: Json | null
          ref: string
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          tournament_id: string
          updated_at: string
        }
        Insert: {
          cancel_token_hash?: string | null
          cancelled_at?: string | null
          created_at?: string
          customer_id: string
          free_entry?: boolean
          gst_cents?: number | null
          hold_expires_at?: string | null
          id?: string
          member_id?: string | null
          pricing_snapshot?: Json | null
          ref?: string
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          total_cents?: number | null
          tournament_id: string
          updated_at?: string
        }
        Update: {
          cancel_token_hash?: string | null
          cancelled_at?: string | null
          created_at?: string
          customer_id?: string
          free_entry?: boolean
          gst_cents?: number | null
          hold_expires_at?: string | null
          id?: string
          member_id?: string | null
          pricing_snapshot?: Json | null
          ref?: string
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          total_cents?: number | null
          tournament_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_entries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_entries_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "member_balances"
            referencedColumns: ["member_id"]
          },
          {
            foreignKeyName: "tournament_entries_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_entries_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_interest: {
        Row: {
          created_at: string
          email: string
          id: string
          name: string
          tournament_id: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          name: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          name?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_interest_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_results: {
        Row: {
          created_at: string
          first_name: string
          id: string
          photo_path: string | null
          place: number
          prize: string | null
          tournament_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          first_name: string
          id?: string
          photo_path?: string | null
          place: number
          prize?: string | null
          tournament_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          first_name?: string
          id?: string
          photo_path?: string | null
          place?: number
          prize?: string | null
          tournament_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_results_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournaments: {
        Row: {
          about: string | null
          blurb: string | null
          created_at: string
          entry_fee_cents: number | null
          featured: boolean
          format_detail: string | null
          id: string
          image_path: string | null
          kind: string
          label: string | null
          location: string
          name: string
          published: boolean
          race_format: string | null
          rules: string | null
          sign_up: string
          slug: string
          sort: number
          spots: number
          starts_at: string | null
          tagline: string | null
          updated_at: string
        }
        Insert: {
          about?: string | null
          blurb?: string | null
          created_at?: string
          entry_fee_cents?: number | null
          featured?: boolean
          format_detail?: string | null
          id?: string
          image_path?: string | null
          kind?: string
          label?: string | null
          location?: string
          name: string
          published?: boolean
          race_format?: string | null
          rules?: string | null
          sign_up?: string
          slug?: string
          sort?: number
          spots: number
          starts_at?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          about?: string | null
          blurb?: string | null
          created_at?: string
          entry_fee_cents?: number | null
          featured?: boolean
          format_detail?: string | null
          id?: string
          image_path?: string | null
          kind?: string
          label?: string | null
          location?: string
          name?: string
          published?: boolean
          race_format?: string | null
          rules?: string | null
          sign_up?: string
          slug?: string
          sort?: number
          spots?: number
          starts_at?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      venue_photos: {
        Row: {
          caption: string | null
          created_at: string
          id: string
          sort: number
          storage_path: string
          updated_at: string
        }
        Insert: {
          caption?: string | null
          created_at?: string
          id?: string
          sort?: number
          storage_path: string
          updated_at?: string
        }
        Update: {
          caption?: string | null
          created_at?: string
          id?: string
          sort?: number
          storage_path?: string
          updated_at?: string
        }
        Relationships: []
      }
      venue_settings: {
        Row: {
          abn: string | null
          address: string | null
          arrive_early_minutes: number
          balance_forfeit_days: number
          booking_alert_email: string | null
          booking_window_days: number
          bookings_open_from: string | null
          business_name: string | null
          cash_variance_threshold_cents: number
          contact_email: string | null
          created_at: string
          gift_fallback_shipping_cents: number
          gift_sender_postcode: string
          hold_ttl_minutes: number
          id: number
          instagram_url: string | null
          intro: string | null
          no_show_hold_minutes: number
          online_cutoff_minutes: number
          phone: string | null
          session_minutes: number
          timezone: string
          updated_at: string
          walkin_last_open_minutes: number
        }
        Insert: {
          abn?: string | null
          address?: string | null
          arrive_early_minutes?: number
          balance_forfeit_days?: number
          booking_alert_email?: string | null
          booking_window_days?: number
          bookings_open_from?: string | null
          business_name?: string | null
          cash_variance_threshold_cents?: number
          contact_email?: string | null
          created_at?: string
          gift_fallback_shipping_cents?: number
          gift_sender_postcode?: string
          hold_ttl_minutes?: number
          id?: number
          instagram_url?: string | null
          intro?: string | null
          no_show_hold_minutes?: number
          online_cutoff_minutes?: number
          phone?: string | null
          session_minutes?: number
          timezone?: string
          updated_at?: string
          walkin_last_open_minutes?: number
        }
        Update: {
          abn?: string | null
          address?: string | null
          arrive_early_minutes?: number
          balance_forfeit_days?: number
          booking_alert_email?: string | null
          booking_window_days?: number
          bookings_open_from?: string | null
          business_name?: string | null
          cash_variance_threshold_cents?: number
          contact_email?: string | null
          created_at?: string
          gift_fallback_shipping_cents?: number
          gift_sender_postcode?: string
          hold_ttl_minutes?: number
          id?: number
          instagram_url?: string | null
          intro?: string | null
          no_show_hold_minutes?: number
          online_cutoff_minutes?: number
          phone?: string | null
          session_minutes?: number
          timezone?: string
          updated_at?: string
          walkin_last_open_minutes?: number
        }
        Relationships: []
      }
    }
    Views: {
      member_balances: {
        Row: {
          balance_minutes: number | null
          member_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_adjust_balance: {
        Args: {
          p_delta_minutes: number
          p_member: string
          p_reason: string
          p_staff: string
        }
        Returns: number
      }
      admin_create_member: {
        Args: { p_member: Json; p_reason: string; p_staff: string }
        Returns: {
          created_at: string
          current_period_end: string | null
          customer_id: string
          ended_at: string | null
          id: string
          member_no: string
          pending_tier_id: string | null
          qr_token_hash: string | null
          qr_version: number
          status: string
          stripe_subscription_id: string | null
          term_ends_at: string | null
          tier_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "members"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_reissue_qr: {
        Args: {
          p_member: string
          p_reason: string
          p_staff: string
          p_token_hash: string
        }
        Returns: undefined
      }
      admin_set_tier_price: {
        Args: {
          p_amount_cents: number
          p_reason: string
          p_staff: string
          p_tier: string
        }
        Returns: {
          active: boolean
          created_at: string
          discount_bp: number
          hours_only: boolean
          id: string
          max_balance_minutes: number
          monthly_free_minutes: number
          monthly_free_tournaments: number
          monthly_price_cents: number
          name: string
          perks: string[]
          sort: number
          stripe_price_id: string | null
          stripe_product_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "membership_tiers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      booking_attach_checkout: {
        Args: { p_booking: string; p_checkout_session_id: string }
        Returns: undefined
      }
      booking_block_clashes: {
        Args: never
        Returns: {
          block_id: string
          bookings: number
        }[]
      }
      booking_blocks_on: {
        Args: { p_date: string; p_resource_type: string }
        Returns: {
          created_at: string
          day_of_week: number | null
          end_time: string
          from_date: string | null
          id: string
          note: string | null
          on_date: string | null
          resource_type_id: string | null
          start_time: string
          until_date: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "booking_blocks"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      booking_cancel: { Args: { p: Json; p_booking: string }; Returns: Json }
      booking_cancel_quote: {
        Args: { p_booking: string; p_now: string; p_venue_fault?: boolean }
        Returns: Json
      }
      booking_confirm: { Args: { p: Json; p_booking: string }; Returns: Json }
      booking_hold: {
        Args: { p: Json }
        Returns: {
          cancel_reason: string | null
          cancel_token_hash: string | null
          cancelled_at: string | null
          cancelled_by_staff_id: string | null
          created_at: string
          customer_id: string
          experience_id: string | null
          free_minutes_used: number
          group_lead_id: string | null
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          move_count: number
          party_size: number
          period: unknown
          pricing_snapshot: Json | null
          ref: string
          referral_code_id: string | null
          refund_cents: number | null
          resource_id: string
          sim_setup: Json | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bookings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      booking_move: {
        Args: {
          p_booking: string
          p_now?: string
          p_staff: string
          p_start: string
        }
        Returns: {
          cancel_reason: string | null
          cancel_token_hash: string | null
          cancelled_at: string | null
          cancelled_by_staff_id: string | null
          created_at: string
          customer_id: string
          experience_id: string | null
          free_minutes_used: number
          group_lead_id: string | null
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          move_count: number
          party_size: number
          period: unknown
          pricing_snapshot: Json | null
          ref: string
          referral_code_id: string | null
          refund_cents: number | null
          resource_id: string
          sim_setup: Json | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bookings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      booking_move_options: {
        Args: { p_booking: string; p_date: string; p_now?: string }
        Returns: {
          closed_online: boolean
          free: boolean
          start_time: string
        }[]
      }
      booking_release_hold: { Args: { p_booking: string }; Returns: string }
      expire_stale_holds: { Args: { p_now?: string }; Returns: number }
      expire_stale_tournament_holds: {
        Args: { p_now?: string }
        Returns: number
      }
      gift_card_switch_on: {
        Args: {
          p_code: string
          p_now?: string
          p_reason: string
          p_staff: string
        }
        Returns: {
          activated_at: string | null
          activated_by: string | null
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          discount_type: string
          discount_value: number
          gift_minutes: number | null
          gift_order_id: string | null
          gift_product_id: string | null
          id: string
          kind: string
          max_uses: number
          updated_at: string
          uses_count: number
          valid_until: string | null
        }
        SetofOptions: {
          from: "*"
          to: "referral_codes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      gift_order_attach_checkout: {
        Args: { p_checkout_session_id: string; p_order: string }
        Returns: undefined
      }
      gift_order_cancel: {
        Args: { p: Json; p_order: string; p_staff: string }
        Returns: Json
      }
      gift_order_confirm: { Args: { p: Json; p_order: string }; Returns: Json }
      gift_order_create: {
        Args: { p: Json }
        Returns: {
          address_line1: string
          address_line2: string | null
          buyer_email: string
          buyer_name: string
          buyer_phone: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          gst_cents: number
          hold_expires_at: string | null
          id: string
          items_cents: number
          paid_at: string | null
          postcode: string
          posted_at: string | null
          posted_by: string | null
          recipient_name: string
          ref: string
          shipping_cents: number
          shipping_source: string
          state: string
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          suburb: string
          token_hash: string
          total_cents: number
          tracking_number: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "gift_card_orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      gift_order_post: {
        Args: { p: Json; p_order: string; p_staff: string }
        Returns: Json
      }
      gift_order_release: { Args: { p_order: string }; Returns: string }
      gift_order_set_tracking: {
        Args: {
          p_order: string
          p_reason: string
          p_staff: string
          p_tracking: string
        }
        Returns: undefined
      }
      member_link_account: {
        Args: {
          p_auth_user: string
          p_email: string
          p_name: string
          p_phone: string
        }
        Returns: string
      }
      membership_apply_invoice: {
        Args: { p: Json; p_member: string }
        Returns: Json
      }
      membership_change_tier: {
        Args: {
          p_member: string
          p_reason: string
          p_staff: string
          p_tier: string
        }
        Returns: Json
      }
      membership_checkout_prepare: {
        Args: {
          p_email: string
          p_name: string
          p_phone: string
          p_staff: string
          p_tier: string
        }
        Returns: Json
      }
      membership_expire_venue: { Args: { p_now?: string }; Returns: number }
      membership_forfeit_balances: { Args: { p_now?: string }; Returns: number }
      membership_issue_first_card: {
        Args: { p_member: string; p_staff: string; p_token_hash: string }
        Returns: undefined
      }
      membership_payment_failed: {
        Args: { p_member: string; p_subscription_id: string }
        Returns: string
      }
      membership_set_stripe_customer: {
        Args: { p_customer: string; p_stripe_customer_id: string }
        Returns: undefined
      }
      membership_sync_subscription: {
        Args: { p: Json; p_member: string }
        Returns: string
      }
      pos_arrive_booking: {
        Args: { p_booking: string; p_now?: string; p_staff: string }
        Returns: {
          booking_id: string | null
          closed_at: string | null
          closed_by: string | null
          closed_in_shift_id: string | null
          created_at: string
          experience_id: string | null
          free_minutes_used: number
          gst_cents: number | null
          id: string
          kind: string
          member_id: string | null
          opened_at: string
          opened_by: string
          package_ends_at: string | null
          package_pay_at_end: boolean
          pricing_snapshot: Json | null
          referral_code_id: string | null
          resource_id: string
          status: string
          total_cents: number | null
          updated_at: string
          void_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_cash_movement: {
        Args: {
          p_amount_cents: number
          p_kind: string
          p_reason: string
          p_staff: string
        }
        Returns: {
          amount_cents: number
          created_at: string
          id: string
          kind: string
          payment_id: string | null
          reason: string | null
          refund_id: string | null
          shift_id: string
          staff_id: string
        }
        SetofOptions: {
          from: "*"
          to: "cash_movements"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_close_session: {
        Args: { p_payload: Json; p_session: string; p_staff: string }
        Returns: Json
      }
      pos_close_shift: {
        Args: {
          p_counted_cash_cents: number
          p_staff: string
          p_terminal_card_total_cents: number
        }
        Returns: {
          card_variance_cents: number | null
          cash_variance_cents: number | null
          closed_at: string | null
          closed_by: string | null
          counted_cash_cents: number | null
          created_at: string
          expected_cash_cents: number | null
          flagged: boolean
          id: string
          opened_at: string
          opening_float_cents: number
          pos_card_total_cents: number | null
          staff_id: string
          terminal_card_total_cents: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "shifts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_mark_no_show: {
        Args: { p_booking: string; p_now?: string; p_staff: string }
        Returns: {
          cancel_reason: string | null
          cancel_token_hash: string | null
          cancelled_at: string | null
          cancelled_by_staff_id: string | null
          created_at: string
          customer_id: string
          experience_id: string | null
          free_minutes_used: number
          group_lead_id: string | null
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          move_count: number
          party_size: number
          period: unknown
          pricing_snapshot: Json | null
          ref: string
          referral_code_id: string | null
          refund_cents: number | null
          resource_id: string
          sim_setup: Json | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "bookings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_open_package: { Args: { p: Json; p_staff: string }; Returns: Json }
      pos_open_package_pay_at_end: {
        Args: { p: Json; p_staff: string }
        Returns: Json
      }
      pos_open_shift: {
        Args: { p_opening_float_cents: number; p_staff: string }
        Returns: {
          card_variance_cents: number | null
          cash_variance_cents: number | null
          closed_at: string | null
          closed_by: string | null
          counted_cash_cents: number | null
          created_at: string
          expected_cash_cents: number | null
          flagged: boolean
          id: string
          opened_at: string
          opening_float_cents: number
          pos_card_total_cents: number | null
          staff_id: string
          terminal_card_total_cents: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "shifts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_open_walk_in: {
        Args: { p_now?: string; p_resource: string; p_staff: string }
        Returns: {
          booking_id: string | null
          closed_at: string | null
          closed_by: string | null
          closed_in_shift_id: string | null
          created_at: string
          experience_id: string | null
          free_minutes_used: number
          gst_cents: number | null
          id: string
          kind: string
          member_id: string | null
          opened_at: string
          opened_by: string
          package_ends_at: string | null
          package_pay_at_end: boolean
          pricing_snapshot: Json | null
          referral_code_id: string | null
          resource_id: string
          status: string
          total_cents: number | null
          updated_at: string
          void_reason: string | null
        }
        SetofOptions: {
          from: "*"
          to: "sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_refund_payment: {
        Args: {
          p_amount_cents: number
          p_payment: string
          p_reason: string
          p_staff: string
        }
        Returns: {
          amount_cents: number
          created_at: string
          id: string
          payment_id: string
          reason: string
          shift_id: string | null
          staff_id: string | null
          stripe_refund_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "refunds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pos_sell_membership: { Args: { p: Json; p_staff: string }; Returns: Json }
      pos_shift_totals: {
        Args: { p_shift: string }
        Returns: {
          expected_cash_cents: number
          pos_card_total_cents: number
        }[]
      }
      pos_void_session: {
        Args: {
          p_now?: string
          p_reason: string
          p_session: string
          p_staff: string
        }
        Returns: Json
      }
      rate_limit_hit: {
        Args: {
          p_key: string
          p_limit: number
          p_now?: string
          p_window_seconds: number
        }
        Returns: {
          allowed: boolean
          hits: number
          reset_at: string
        }[]
      }
      register_pin_attempt: {
        Args: {
          p_lock_minutes?: number
          p_max_attempts?: number
          p_staff_id: string
          p_success: boolean
        }
        Returns: {
          accepted: boolean
          failed_count: number
          just_locked: boolean
          locked_until: string
        }[]
      }
      tournament_attach_checkout: {
        Args: { p_checkout_session_id: string; p_entry: string }
        Returns: undefined
      }
      tournament_confirm: { Args: { p: Json; p_entry: string }; Returns: Json }
      tournament_counter_entry: {
        Args: { p: Json; p_staff: string }
        Returns: Json
      }
      tournament_hold: {
        Args: { p: Json }
        Returns: {
          cancel_token_hash: string | null
          cancelled_at: string | null
          created_at: string
          customer_id: string
          free_entry: boolean
          gst_cents: number | null
          hold_expires_at: string | null
          id: string
          member_id: string | null
          pricing_snapshot: Json | null
          ref: string
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          total_cents: number | null
          tournament_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "tournament_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      tournament_release_hold: { Args: { p_entry: string }; Returns: string }
      tournament_spots_left: {
        Args: { p_now?: string; p_tournament: string }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const

