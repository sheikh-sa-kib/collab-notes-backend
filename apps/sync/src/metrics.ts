export class SyncMetrics {
  public roomsActive = 0;
  public connectionsActive = 0;
  public updatesReceivedTotal = 0;
  public updatesBroadcastTotal = 0;
  public bytesPersistedTotal = 0;
  public compactionsTotal = 0;
  public compactionRatioLast = 0;
  public awarenessMsgsTotal = 0;
  public authDenialsTotal = 0;
  public roomGcTotal = 0;

  public formatPrometheus(): string {
    return [
      '# HELP rooms_active Current active rooms in memory',
      '# TYPE rooms_active gauge',
      `rooms_active ${this.roomsActive}`,
      '',
      '# HELP connections_active Current active WebSocket connections',
      '# TYPE connections_active gauge',
      `connections_active ${this.connectionsActive}`,
      '',
      '# HELP updates_received_total Total incremental updates received from clients',
      '# TYPE updates_received_total counter',
      `updates_received_total ${this.updatesReceivedTotal}`,
      '',
      '# HELP updates_broadcast_total Total updates broadcast to peer connections',
      '# TYPE updates_broadcast_total counter',
      `updates_broadcast_total ${this.updatesBroadcastTotal}`,
      '',
      '# HELP bytes_persisted_total Total update bytes persisted to Postgres',
      '# TYPE bytes_persisted_total counter',
      `bytes_persisted_total ${this.bytesPersistedTotal}`,
      '',
      '# HELP compactions_total Total compaction runs executed',
      '# TYPE compactions_total counter',
      `compactions_total ${this.compactionsTotal}`,
      '',
      '# HELP compaction_ratio_last Last observed compaction byte reduction percentage',
      '# TYPE compaction_ratio_last gauge',
      `compaction_ratio_last ${this.compactionRatioLast.toFixed(2)}`,
      '',
      '# HELP awareness_msgs_total Total awareness frames processed',
      '# TYPE awareness_msgs_total counter',
      `awareness_msgs_total ${this.awarenessMsgsTotal}`,
      '',
      '# HELP auth_denials_total Total unauthorized messages rejected',
      '# TYPE auth_denials_total counter',
      `auth_denials_total ${this.authDenialsTotal}`,
      '',
      '# HELP room_gc_total Total empty rooms garbage collected',
      '# TYPE room_gc_total counter',
      `room_gc_total ${this.roomGcTotal}`,
    ].join('\n');
  }
}

export const metrics = new SyncMetrics();
