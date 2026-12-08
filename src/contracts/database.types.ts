export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      camp_roadblocks: {
        Row: { created_by_name: string; updated_by_name: string; path_edge_id: string | null; path_coordinates: Json | null; id: string; title: string; reason: string; location_name: string; description: string; latitude: number; longitude: number; radius_meters: number; is_active: boolean; starts_at: string; expires_at: string; revision: number; created_by: string; updated_by: string; created_at: string; updated_at: string }
        Insert: { created_by_name?: string; updated_by_name?: string; path_edge_id?: string | null; path_coordinates?: Json | null; id: string; title: string; reason: string; location_name: string; description: string; latitude: number; longitude: number; radius_meters: number; is_active: boolean; starts_at: string; expires_at: string; revision?: number; created_by: string; updated_by: string; created_at?: string; updated_at?: string }
        Update: Partial<Database["public"]["Tables"]["camp_roadblocks"]["Insert"]>
        Relationships: []
      }
      active_sessions: {
        Row: {
          checked_out_at: string | null
          checked_in_at: string
          created_at: string
          current_latitude: number | null
          current_longitude: number | null
          current_zone_id: string | null
          ended_reason: string | null
          expired_at: string | null
          expires_at: string
          gate_code: string
          gate_id: string | null
          is_geofenced: boolean
          is_in_restricted_zone: boolean
          last_active: string
          last_location_at: string | null
          map_canvas_id: string | null
          map_version: number | null
          retention_until: string
          session_id: string
          status: string
          user_id: string
          user_name: string
          user_type: string
          visitor_visit_id: string | null
        }
        Insert: {
          checked_out_at?: string | null
          checked_in_at?: string
          created_at?: string
          current_latitude?: number | null
          current_longitude?: number | null
          current_zone_id?: string | null
          ended_reason?: string | null
          expired_at?: string | null
          expires_at?: string
          gate_code: string
          gate_id?: string | null
          is_geofenced?: boolean
          is_in_restricted_zone?: boolean
          last_active?: string
          last_location_at?: string | null
          map_canvas_id?: string | null
          map_version?: number | null
          retention_until?: string
          session_id: string
          status?: string
          user_id: string
          user_name: string
          user_type?: string
          visitor_visit_id?: string | null
        }
        Update: {
          checked_out_at?: string | null
          checked_in_at?: string
          created_at?: string
          current_latitude?: number | null
          current_longitude?: number | null
          current_zone_id?: string | null
          ended_reason?: string | null
          expired_at?: string | null
          expires_at?: string
          gate_code?: string
          gate_id?: string | null
          is_geofenced?: boolean
          is_in_restricted_zone?: boolean
          last_active?: string
          last_location_at?: string | null
          map_canvas_id?: string | null
          map_version?: number | null
          retention_until?: string
          session_id?: string
          status?: string
          user_id?: string
          user_name?: string
          user_type?: string
          visitor_visit_id?: string | null
        }
        Relationships: []
      }
      analytics_area_configs: {
        Row: {
          area_code: string
          building_code: string | null
          capacity_limit: number | null
          created_at: string
          description: string
          display_order: number
          facility_building_id: number | null
          id: number
          is_enabled: boolean
          name: string
          updated_at: string
        }
        Insert: {
          area_code: string
          building_code?: string | null
          capacity_limit?: number | null
          created_at?: string
          description?: string
          display_order?: number
          facility_building_id?: number | null
          id?: number
          is_enabled?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          area_code?: string
          building_code?: string | null
          capacity_limit?: number | null
          created_at?: string
          description?: string
          display_order?: number
          facility_building_id?: number | null
          id?: number
          is_enabled?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "analytics_area_configs_facility_building_id_fkey"
            columns: ["facility_building_id"]
            isOneToOne: false
            referencedRelation: "facility_buildings"
            referencedColumns: ["id"]
          },
        ]
      }
      alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          assistance_action: string | null
          assistance_at: string | null
          assistance_notes: string | null
          assigned_admin_id: string | null
          created_at: string
          id: string
          kind: string
          message: string
          map_canvas_id: string | null
          map_version: number | null
          operator_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          retention_until: string
          session_id: string | null
          severity: string
          status: string
          zone_id: string | null
          user_name: string
          user_type: string
          updated_at: string
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          assistance_action?: string | null
          assistance_at?: string | null
          assistance_notes?: string | null
          assigned_admin_id?: string | null
          created_at?: string
          id: string
          kind?: string
          message: string
          map_canvas_id?: string | null
          map_version?: number | null
          operator_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          retention_until?: string
          session_id?: string | null
          severity?: string
          status?: string
          zone_id?: string | null
          user_name: string
          user_type: string
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          assistance_action?: string | null
          assistance_at?: string | null
          assistance_notes?: string | null
          assigned_admin_id?: string | null
          created_at?: string
          id?: string
          kind?: string
          message?: string
          map_canvas_id?: string | null
          map_version?: number | null
          operator_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          retention_until?: string
          session_id?: string | null
          severity?: string
          status?: string
          zone_id?: string | null
          user_name?: string
          user_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "active_sessions"
            referencedColumns: ["session_id"]
          },
        ]
      }
      alert_action_events: {
        Row: {
          action: string
          actor_id: string | null
          alert_id: string
          assistance_action: string | null
          assigned_admin_id: string | null
          created_at: string
          id: number
          notes: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          alert_id: string
          assistance_action?: string | null
          assigned_admin_id?: string | null
          created_at?: string
          id?: number
          notes?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          alert_id?: string
          assistance_action?: string | null
          assigned_admin_id?: string | null
          created_at?: string
          id?: number
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "alert_action_events_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      departments: {
        Row: {
          code: string
          contact_number: string | null
          description: string | null
          floor_info: string | null
          id: string
          latitude: number
          longitude: number
          name: string
        }
        Insert: {
          code: string
          contact_number?: string | null
          description?: string | null
          floor_info?: string | null
          id: string
          latitude: number
          longitude: number
          name: string
        }
        Update: {
          code?: string
          contact_number?: string | null
          description?: string | null
          floor_info?: string | null
          id?: string
          latitude?: number
          longitude?: number
          name?: string
        }
        Relationships: []
      }
      facility_buildings: {
        Row: {
          access_level: string
          canvas_id: string
          code: string | null
          created_at: string
          description: string | null
          geom: unknown
          id: number
          is_public: boolean
          name: string
          updated_at: string
        }
        Insert: {
          access_level?: string
          canvas_id: string
          code?: string | null
          created_at?: string
          description?: string | null
          geom: unknown
          id?: number
          is_public?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          access_level?: string
          canvas_id?: string
          code?: string | null
          created_at?: string
          description?: string | null
          geom?: unknown
          id?: number
          is_public?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "facility_buildings_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      gates: {
        Row: {
          code: string
          description: string | null
          id: string
          latitude: number
          longitude: number
          name: string
        }
        Insert: {
          code: string
          description?: string | null
          id: string
          latitude: number
          longitude: number
          name: string
        }
        Update: {
          code?: string
          description?: string | null
          id?: string
          latitude?: number
          longitude?: number
          name?: string
        }
        Relationships: []
      }
      location_logs: {
        Row: {
          id: string
          is_in_restricted_zone: boolean
          is_within_geofence: boolean
          latitude: number
          longitude: number
          map_canvas_id: string | null
          map_version: number | null
          retention_until: string
          session_id: string
          timestamp: string
          zone_id: string | null
        }
        Insert: {
          id: string
          is_in_restricted_zone?: boolean
          is_within_geofence?: boolean
          latitude: number
          longitude: number
          map_canvas_id?: string | null
          map_version?: number | null
          retention_until?: string
          session_id: string
          timestamp?: string
          zone_id?: string | null
        }
        Update: {
          id?: string
          is_in_restricted_zone?: boolean
          is_within_geofence?: boolean
          latitude?: number
          longitude?: number
          map_canvas_id?: string | null
          map_version?: number | null
          retention_until?: string
          session_id?: string
          timestamp?: string
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "location_logs_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "active_sessions"
            referencedColumns: ["session_id"]
          },
        ]
      }
      live_qr_challenges: {
        Row: {
          consumed_at: string | null
          consumed_by: string | null
          expires_at: string
          gate_code: string
          issued_at: string
          retention_until: string
          token_hash: string
          token_id: string
        }
        Insert: {
          consumed_at?: string | null
          consumed_by?: string | null
          expires_at: string
          gate_code: string
          issued_at?: string
          retention_until?: string
          token_hash: string
          token_id: string
        }
        Update: {
          consumed_at?: string | null
          consumed_by?: string | null
          expires_at?: string
          gate_code?: string
          issued_at?: string
          retention_until?: string
          token_hash?: string
          token_id?: string
        }
        Relationships: []
      }
      locations: {
        Row: {
          access_level: string
          canvas_id: string | null
          code: string | null
          created_at: string
          facility_building_id: number | null
          geom: unknown
          id: number
          is_public: boolean
          is_approved_civilian_gate: boolean
          is_primary_entrance: boolean
          location_type: string
          name: string
          survey_accuracy_m: number | null
          survey_captured_at: string | null
          survey_sample_count: number | null
        }
        Insert: {
          access_level?: string
          canvas_id?: string | null
          code?: string | null
          created_at?: string
          facility_building_id?: number | null
          geom: unknown
          id?: number
          is_public?: boolean
          is_approved_civilian_gate?: boolean
          is_primary_entrance?: boolean
          location_type?: string
          name: string
          survey_accuracy_m?: number | null
          survey_captured_at?: string | null
          survey_sample_count?: number | null
        }
        Update: {
          access_level?: string
          canvas_id?: string | null
          code?: string | null
          created_at?: string
          facility_building_id?: number | null
          geom?: unknown
          id?: number
          is_public?: boolean
          is_approved_civilian_gate?: boolean
          is_primary_entrance?: boolean
          location_type?: string
          name?: string
          survey_accuracy_m?: number | null
          survey_captured_at?: string | null
          survey_sample_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "locations_facility_building_canvas_fkey"
            columns: ["facility_building_id", "canvas_id"]
            isOneToOne: false
            referencedRelation: "facility_buildings"
            referencedColumns: ["id", "canvas_id"]
          },
          {
            foreignKeyName: "locations_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      map_canvases: {
        Row: {
          alignment: Json | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          mime_type: string
          name: string
          north_east_lat: number
          north_east_lng: number
          original_filename: string
          presentation: Json
          published_at: string | null
          published_by: string | null
          south_west_lat: number
          south_west_lng: number
          source_canvas_id: string | null
          status: string
          storage_path: string
          validated_at: string | null
          validation_report: Json | null
          version: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          mime_type: string
          name: string
          north_east_lat: number
          north_east_lng: number
          original_filename: string
          presentation?: Json
          alignment?: Json | null
          published_at?: string | null
          published_by?: string | null
          south_west_lat: number
          south_west_lng: number
          source_canvas_id?: string | null
          status?: string
          storage_path: string
          validated_at?: string | null
          validation_report?: Json | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          mime_type?: string
          name?: string
          north_east_lat?: number
          north_east_lng?: number
          original_filename?: string
          presentation?: Json
          alignment?: Json | null
          published_at?: string | null
          published_by?: string | null
          south_west_lat?: number
          south_west_lng?: number
          source_canvas_id?: string | null
          status?: string
          storage_path?: string
          validated_at?: string | null
          validation_report?: Json | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "map_canvases_source_canvas_id_fkey"
            columns: ["source_canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      map_publication_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          error_code: string | null
          error_message: string | null
          id: number
          result: string
          source_canvas_id: string | null
          source_version: number | null
          target_canvas_id: string | null
          target_version: number | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          error_code?: string | null
          error_message?: string | null
          id?: number
          result: string
          source_canvas_id?: string | null
          source_version?: number | null
          target_canvas_id?: string | null
          target_version?: number | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          error_code?: string | null
          error_message?: string | null
          id?: number
          result?: string
          source_canvas_id?: string | null
          source_version?: number | null
          target_canvas_id?: string | null
          target_version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "map_publication_audit_source_canvas_id_fkey"
            columns: ["source_canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "map_publication_audit_target_canvas_id_fkey"
            columns: ["target_canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      pathways: {
        Row: {
          canvas_id: string | null
          created_at: string
          geom: unknown
          id: number
          length_m: number
          name: string | null
          source: number | null
          target: number | null
          updated_at: string
        }
        Insert: {
          canvas_id?: string | null
          created_at?: string
          geom: unknown
          id?: number
          length_m?: number
          name?: string | null
          source?: number | null
          target?: number | null
          updated_at?: string
        }
        Update: {
          canvas_id?: string | null
          created_at?: string
          geom?: unknown
          id?: number
          length_m?: number
          name?: string | null
          source?: number | null
          target?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pathways_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      restricted_areas: {
        Row: {
          description: string | null
          id: string
          name: string
          polygon_coordinates: Json
          severity: string
        }
        Insert: {
          description?: string | null
          id: string
          name: string
          polygon_coordinates: Json
          severity?: string
        }
        Update: {
          description?: string | null
          id?: string
          name?: string
          polygon_coordinates?: Json
          severity?: string
        }
        Relationships: []
      }
      restricted_zones: {
        Row: {
          canvas_id: string | null
          created_at: string
          description: string | null
          geom: unknown
          id: number
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          canvas_id?: string | null
          created_at?: string
          description?: string | null
          geom: unknown
          id?: number
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          canvas_id?: string | null
          created_at?: string
          description?: string | null
          geom?: unknown
          id?: number
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restricted_zones_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "map_canvases"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_points: {
        Row: {
          access_level: string
          accuracy_m: number
          captured_at: string
          code: string | null
          created_at: string
          created_by: string
          id: string
          is_public: boolean
          latitude: number
          longitude: number
          name: string
          point_type: string
          sample_count: number
          updated_at: string
        }
        Insert: {
          access_level: string
          accuracy_m: number
          captured_at: string
          code?: string | null
          created_at?: string
          created_by?: string
          id?: string
          is_public?: boolean
          latitude: number
          longitude: number
          name: string
          point_type: string
          sample_count: number
          updated_at?: string
        }
        Update: {
          access_level?: string
          accuracy_m?: number
          captured_at?: string
          code?: string | null
          created_at?: string
          created_by?: string
          id?: string
          is_public?: boolean
          latitude?: number
          longitude?: number
          name?: string
          point_type?: string
          sample_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      visitor_anonymous_auth_cleanup: {
        Row: {
          anonymous_user_id: string
          created_at: string
          eligible_at: string
        }
        Insert: {
          anonymous_user_id: string
          created_at?: string
          eligible_at?: string
        }
        Update: {
          anonymous_user_id?: string
          created_at?: string
          eligible_at?: string
        }
        Relationships: []
      }
      visitor_media: {
        Row: {
          byte_size: number
          captured_at: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: string
          mime_type: string
          retention_until: string
          storage_path: string
          visitor_visit_id: string
        }
        Insert: {
          byte_size: number
          captured_at?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: string
          mime_type: string
          retention_until?: string
          storage_path: string
          visitor_visit_id: string
        }
        Update: {
          byte_size?: number
          captured_at?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: string
          mime_type?: string
          retention_until?: string
          storage_path?: string
          visitor_visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_media_visitor_visit_id_fkey"
            columns: ["visitor_visit_id"]
            isOneToOne: false
            referencedRelation: "visitor_visits"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_profile_access_events: {
        Row: {
          action: string
          admin_user_id: string | null
          created_at: string
          id: number
          media_kind: string | null
          visitor_visit_id: string
        }
        Insert: {
          action: string
          admin_user_id?: string | null
          created_at?: string
          id?: number
          media_kind?: string | null
          visitor_visit_id: string
        }
        Update: {
          action?: string
          admin_user_id?: string | null
          created_at?: string
          id?: number
          media_kind?: string | null
          visitor_visit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_profile_access_events_visitor_visit_id_fkey"
            columns: ["visitor_visit_id"]
            isOneToOne: false
            referencedRelation: "visitor_visits"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_visits: {
        Row: {
          activated_at: string | null
          anonymous_user_id: string
          checked_out_at: string | null
          created_at: string
          destination_entrance_location_id: number | null
          destination_place_id: string | null
          navigation_release_id: number | null
          destination_facility_id: number | null
          destination_name: string | null
          draft_expires_at: string
          full_name: string | null
          gate_code: string
          id: string
          media_retention_until: string
          privacy_notice_acknowledged_at: string | null
          privacy_notice_version: string | null
          purpose: string | null
          qr_token_id: string
          retention_until: string
          session_id: string | null
          status: string
          submitted_at: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
        }
        Insert: {
          activated_at?: string | null
          anonymous_user_id: string
          checked_out_at?: string | null
          created_at?: string
          destination_entrance_location_id?: number | null
          destination_place_id?: string | null
          navigation_release_id?: number | null
          destination_facility_id?: number | null
          destination_name?: string | null
          draft_expires_at?: string
          full_name?: string | null
          gate_code: string
          id?: string
          media_retention_until?: string
          privacy_notice_acknowledged_at?: string | null
          privacy_notice_version?: string | null
          purpose?: string | null
          qr_token_id: string
          retention_until?: string
          session_id?: string | null
          status?: string
          submitted_at?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Update: {
          activated_at?: string | null
          anonymous_user_id?: string
          checked_out_at?: string | null
          created_at?: string
          destination_entrance_location_id?: number | null
          destination_place_id?: string | null
          navigation_release_id?: number | null
          destination_facility_id?: number | null
          destination_name?: string | null
          draft_expires_at?: string
          full_name?: string | null
          gate_code?: string
          id?: string
          media_retention_until?: string
          privacy_notice_acknowledged_at?: string | null
          privacy_notice_version?: string | null
          purpose?: string | null
          qr_token_id?: string
          retention_until?: string
          session_id?: string | null
          status?: string
          submitted_at?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_visits_anonymous_user_id_fkey"
            columns: ["anonymous_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_visits_destination_entrance_location_id_fkey"
            columns: ["destination_entrance_location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_visits_destination_facility_id_fkey"
            columns: ["destination_facility_id"]
            isOneToOne: false
            referencedRelation: "facility_buildings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_visits_qr_token_id_fkey"
            columns: ["qr_token_id"]
            isOneToOne: false
            referencedRelation: "live_qr_challenges"
            referencedColumns: ["token_id"]
          },
          {
            foreignKeyName: "visitor_visits_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "active_sessions"
            referencedColumns: ["session_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      send_visitor_sos_v1: { Args: { p_visit_id: string }; Returns: Json }
      list_visitor_sos_v1: {
        Args: { p_history: boolean; p_before?: string; p_before_id?: string }
        Returns: Json
      }
      acknowledge_visitor_sos_v1: { Args: { p_sos_id: string }; Returns: undefined }
      staff_facilities_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_visitor_inbox_v1: { Args: { p_before?: string; p_before_id?: string }; Returns: Json }
      mark_visitor_arrival_read_v1: { Args: { p_visit_id: string }; Returns: undefined }
      activate_visitor_navigation_v1: { Args: { p_visit_id: string; p_place_id: string; p_lat: number; p_lng: number; p_full_name: string; p_purpose: string }; Returns: Json }
      acknowledge_alert_v1: {
        Args: {
          p_admin_id?: string | null
          p_alert_id: string
          p_note?: string | null
        }
        Returns: Json
      }
      activate_map_canvas: { Args: { p_canvas_id: string }; Returns: Json }
      activate_map_canvas_v1: { Args: { p_canvas_id: string }; Returns: Json }
      assign_alert_v1: {
        Args: {
          p_admin_id?: string | null
          p_alert_id: string
          p_assigned_admin_id: string
          p_note?: string | null
        }
        Returns: Json
      }
      save_map_builder_workspace_v1: {
        Args: { p_workspace: Json }
        Returns: Json
      }
      get_map_builder_workspace_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      calculate_draft_route_v1: {
        Args: { p_canvas_id: string; start_lat: number; start_lng: number; dest_lat: number; dest_lng: number; p_expected_map_version: number; p_request_id: string }
        Returns: Json
      }
      calculate_safe_route_to_facility: {
        Args: {
          p_facility_id: number
          start_lat: number
          start_lng: number
        }
        Returns: {
          dest_node: number
          destination_geojson: Json
          entrance_location_id: number
          facility_id: number
          route_geojson: Json
          start_node: number
          total_length_m: number
        }[]
      }
      calculate_safe_route: {
        Args: {
          dest_lat: number
          dest_lng: number
          start_lat: number
          start_lng: number
        }
        Returns: {
          dest_node: number
          route_geojson: Json
          start_node: number
          total_length_m: number
        }[]
      }
      calculate_safe_route_to_facility_v2: {
        Args: {
          p_expected_map_version?: number | null
          p_facility_id: number
          p_max_snap_distance_m?: number
          p_request_id?: string | null
          start_lat: number
          start_lng: number
        }
        Returns: Json
      }
      calculate_safe_route_v2: {
        Args: {
          dest_lat: number
          dest_lng: number
          p_expected_map_version?: number | null
          p_max_snap_distance_m?: number
          p_request_id?: string | null
          start_lat: number
          start_lng: number
        }
        Returns: Json
      }
      check_out_live_session_v1: {
        Args: {
          p_reason?: string
          p_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      take_over_live_session_v1: {
        Args: { p_user_id: string }
        Returns: Json
      }
      cleanup_live_data_v1: {
        Args: { p_batch_size?: number; p_now?: string | null }
        Returns: Json
      }
      cleanup_visitor_access_v1: {
        Args: { p_batch_size?: number; p_now?: string | null }
        Returns: Json
      }
      activate_visitor_visit_v1: {
        Args: {
          p_destination_entrance_location_id?: number | null
          p_destination_facility_id: number
          p_destination_name: string
          p_session_id: string
          p_visit_id: string
        }
        Returns: Json
      }
      close_visitor_visit_v1: {
        Args: { p_reason?: string; p_session_id: string; p_visit_id: string }
        Returns: Json
      }
      create_visitor_draft_v1: {
        Args: {
          p_gate_code: string
          p_privacy_notice_version: string
          p_qr_token_hash: string
          p_qr_token_id: string
          p_terms_version: string
        }
        Returns: Json
      }
      expire_live_sessions_v1: {
        Args: { p_limit?: number; p_now?: string | null }
        Returns: Json
      }
      get_active_map_layout: { Args: never; Returns: Json }
      get_active_map_layout_v1: { Args: never; Returns: Json }
      get_active_map_layout_with_presentation_v1: { Args: never; Returns: Json }
      get_active_map_metadata_v1: { Args: never; Returns: Json }
      get_admin_analytics_snapshot_v1: {
        Args: { p_now?: string | null }
        Returns: Json
      }
      get_admin_activity_summary_v1: {
        Args: { p_day: string }
        Returns: Json
      }
      get_admin_map_layout_version_v1: {
        Args: { p_canvas_id: string }
        Returns: Json
      }
      get_admin_map_layout_with_presentation_v1: {
        Args: { p_canvas_id: string }
        Returns: Json
      }
      get_map_layout_version: { Args: { p_canvas_id: string }; Returns: Json }
      get_map_publication_history_v1: {
        Args: { p_limit?: number }
        Returns: Json
      }
      record_alert_assistance_v1: {
        Args: {
          p_admin_id?: string | null
          p_alert_id: string
          p_assistance_action: string
          p_notes?: string | null
        }
        Returns: Json
      }
      record_live_location_v1: {
        Args: {
          p_captured_at?: string | null
          p_lat: number
          p_lng: number
          p_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      record_visitor_media_v1: {
        Args: {
          p_byte_size: number
          p_captured_at?: string | null
          p_kind: string
          p_mime_type: string
          p_storage_path: string
          p_visit_id: string
        }
        Returns: Json
      }
      record_visitor_profile_access_v1: {
        Args: { p_action: string; p_media_kind?: string | null; p_visit_id: string }
        Returns: Json
      }
      submit_visitor_visit_v1: {
        Args: { p_visit_id: string }
        Returns: Json
      }
      touch_live_session_v1: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: Json
      }
      update_visitor_draft_v1: {
        Args: { p_full_name: string; p_purpose: string; p_visit_id: string }
        Returns: Json
      }
      resolve_alert_v1: {
        Args: {
          p_admin_id?: string | null
          p_alert_id: string
          p_note?: string | null
        }
        Returns: Json
      }
      create_map_draft_v1: {
        Args: {
          p_facility_buildings?: Json
          p_locations?: Json
          p_mime_type: string
          p_name: string
          p_north_east_lat: number
          p_north_east_lng: number
          p_original_filename: string
          p_pathways?: Json
          p_restricted_zones?: Json
          p_source_canvas_id?: string | null
          p_south_west_lat: number
          p_south_west_lng: number
          p_storage_path: string
        }
        Returns: Json
      }
      create_map_draft_with_presentation_v1: {
        Args: {
          p_facility_buildings?: Json
          p_locations?: Json
          p_mime_type: string
          p_name: string
          p_north_east_lat: number
          p_north_east_lng: number
          p_original_filename: string
          p_pathways?: Json
          p_presentation?: Json
          p_restricted_zones?: Json
          p_source_canvas_id?: string | null
          p_south_west_lat: number
          p_south_west_lng: number
          p_storage_path: string
        }
        Returns: Json
      }
      create_map_draft_with_alignment_v1: {
        Args: {
          p_name: string
          p_storage_path: string
          p_original_filename: string
          p_mime_type: string
          p_south_west_lat: number
          p_south_west_lng: number
          p_north_east_lat: number
          p_north_east_lng: number
          p_locations?: Json
          p_pathways?: Json
          p_restricted_zones?: Json
          p_facility_buildings?: Json
          p_source_canvas_id?: string
          p_alignment?: Json
          p_presentation?: Json
        }
        Returns: Json
      }
      publish_map_draft_v1: {
        Args: { p_activate?: boolean; p_canvas_id: string }
        Returns: Json
      }
      publish_map_features: {
        Args: {
          p_locations?: Json
          p_pathways?: Json
          p_restricted_zones?: Json
        }
        Returns: Json
      }
      publish_map_layout: {
        Args: {
          p_facility_buildings?: Json
          p_locations?: Json
          p_mime_type: string
          p_name: string
          p_north_east_lat: number
          p_north_east_lng: number
          p_original_filename: string
          p_pathways?: Json
          p_restricted_zones?: Json
          p_south_west_lat: number
          p_south_west_lng: number
          p_storage_path: string
        }
        Returns: Json
      }
      start_live_session_v1: {
        Args: {
          p_expires_in_seconds?: number | null
          p_gate_code: string
          p_lat?: number | null
          p_lng?: number | null
          p_qr_token_hash?: string | null
          p_qr_token_id?: string | null
          p_session_id: string
          p_user_id: string
          p_user_name: string
          p_user_type: string
        }
        Returns: Json
      }
      rollback_map_canvas_v1: {
        Args: { p_target_canvas_id: string }
        Returns: Json
      }
      validate_map_layout: {
        Args: {
          p_endpoint_tolerance_m?: number
          p_facility_buildings?: Json
          p_locations?: Json
          p_min_path_length_m?: number
          p_north_east_lat: number
          p_north_east_lng: number
          p_pathways?: Json
          p_restricted_zones?: Json
          p_south_west_lat: number
          p_south_west_lng: number
        }
        Returns: Json
      }
      validate_map_version: {
        Args: {
          p_canvas_id: string
          p_endpoint_tolerance_m?: number
          p_min_path_length_m?: number
        }
        Returns: Json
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
