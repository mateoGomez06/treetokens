export interface CompensationRequestedEvent {
  readonly compensation_id: string;
  readonly merchant_id: string;
  readonly is_test: boolean;
  readonly external_order_id: string;
}
