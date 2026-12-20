export type StageKey =
  | 'cutting'
  | 'print_emb'
  | 'stitching'
  | 'overlock'
  | 'kaj_button'
  | 'washing'
  | 'press'
  | 'packing';

export const STAGE_DEFINITIONS: Array<{
  key: StageKey;
  label: string;
  roleLabel: string;
  optional: boolean;
}> = [
  { key: 'cutting', label: 'Cutting', roleLabel: 'Cutting Master', optional: false },
  { key: 'print_emb', label: 'Print / Embroidery', roleLabel: 'Printer / Emb Unit', optional: true },
  { key: 'stitching', label: 'Tailor Stitching', roleLabel: 'Tailor', optional: false },
  { key: 'overlock', label: 'Overlock', roleLabel: 'Overlock Operator', optional: true },
  { key: 'kaj_button', label: 'Kaj-Button', roleLabel: 'Kaj-Button Operator', optional: true },
  { key: 'washing', label: 'Washing', roleLabel: 'Washing Unit', optional: true },
  { key: 'press', label: 'Pressman', roleLabel: 'Pressman', optional: false },
  { key: 'packing', label: 'Packing', roleLabel: 'Packer', optional: false },
];

export const RAW_MATERIAL_CATEGORIES = [
  'Packing Box',
  'Button',
  'Zip',
  'Elastic',
  'Label / Tag',
  'Polybag',
  'Thread / Interlining',
  'Other Trim',
] as const;

export interface Vendor {
  id: string;
  name: string;
  type: 'Fabric' | 'Raw Material' | 'Both';
  phone: string;
  city: string;
  gstin?: string;
  credit_days: number;
  total_billed?: number;
  total_paid?: number;
  balance_due?: number;
}

export interface FabricPurchase {
  id: string;
  bill_no: string;
  date: string;
  due_date: string;
  credit_days: number;
  vendor_id: string;
  vendor_name: string;
  fabric_name: string;
  gsm: string;
  color: string;
  unit: 'mtr' | 'kg' | 'yards';
  qty: number;
  rate: number;
  total_amount: number;
  status: 'in_stock' | 'upcoming';
  received_date?: string;
  consumed_qty: number;
  remaining_qty: number;
  notes?: string;
}

export interface MaterialPurchase {
  id: string;
  bill_no: string;
  date: string;
  due_date: string;
  credit_days: number;
  vendor_id: string;
  vendor_name: string;
  category: string;
  item_name: string;
  unit: 'pcs' | 'box' | 'roll' | 'kg' | 'pkt';
  qty: number;
  rate: number;
  total_amount: number;
  consumed_qty: number;
  remaining_qty: number;
  notes?: string;
}

export interface Article {
  id: string;
  code: string;
  name: string;
  category: string;
  sizes: string;
  barcode: string;
  std_fabric_per_pc: number;
  mrp: number;
  wholesale_rate: number;
  image?: string;
  operations?: StageKey[];
  stage_rates: Partial<Record<StageKey, number>>;
  produced_qty?: number;
  sold_qty?: number;
  ready_stock?: number;
}

export interface Worker {
  id: string;
  name: string;
  stage: StageKey;
  phone: string;
  city: string;
  default_rate: number;
  lots_count?: number;
  pcs_completed?: number;
  shortage_pcs?: number;
  total_earned?: number;
  total_paid?: number;
  balance_due?: number;
}

export interface StageWorkerAllocation {
  worker_id: string;
  worker_name: string;
  input_qty: number;
  output_qty: number;
  rejection_qty: number;
  shortage_qty: number;
  rate_per_pc: number;
  wage_amount: number;
}

export interface LotStageEntry {
  stage: StageKey;
  label: string;
  optional: boolean;
  status: 'pending' | 'in_progress' | 'completed' | 'skipped';
  worker_id: string;
  worker_name: string;
  workers?: StageWorkerAllocation[];
  rate_per_pc: number;
  input_qty: number;
  output_qty: number;
  rejection_qty: number;
  shortage_qty: number;
  shortage_pct: number;
  wage_amount: number;
  date_in?: string;
  date_out?: string;
  notes?: string;
}

export interface ProductionLot {
  id: string;
  lot_no: number;
  date: string;
  article_id: string;
  article_code: string;
  article_name: string;
  barcode: string;
  sizes: string;
  issued_qty: number;
  fabrics_used: Array<{
    fabric_id: string;
    fabric_name: string;
    unit: string;
    qty: number;
    rate: number;
    cost: number;
  }>;
  materials_used: Array<{
    material_id: string;
    item_name: string;
    category: string;
    unit: string;
    qty: number;
    rate: number;
    cost: number;
  }>;
  total_fabric_qty: number;
  fabric_per_pc: number;
  fabric_cost_per_pc: number;
  material_cost_per_pc: number;
  labour_cost_per_pc: number;
  shortage_cost_per_pc?: number;
  shortage_loss_amount?: number;
  total_cost_per_pc: number;
  stages: LotStageEntry[];
  current_stage: StageKey | 'completed';
  final_packed_qty: number;
  total_shortage_qty: number;
  total_shortage_pct: number;
  status: 'in_production' | 'completed';
  parent_lot_no?: number;
  split_label?: string;
  notes?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  city: string;
  gstin?: string;
  credit_days: number;
  total_sales?: number;
  total_received?: number;
  balance_due?: number;
  overdue_amount?: number;
  max_days_overdue?: number;
}

export interface SalesInvoice {
  id: string;
  invoice_no: string;
  serial_no: number;
  date: string;
  due_date: string;
  customer_id: string;
  customer_name: string;
  items: Array<{
    article_id: string;
    article_code: string;
    article_name: string;
    barcode: string;
    qty: number;
    rate: number;
    amount: number;
  }>;
  total_qty: number;
  subtotal: number;
  discount: number;
  tax?: number;
  net_amount: number;
  paid_amount: number;
  balance_due: number;
  payment_mode: string;
  status: 'Paid' | 'Partial' | 'Pending';
  days_overdue?: number;
  notes?: string;
}
