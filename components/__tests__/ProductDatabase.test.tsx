import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductDatabase from '../ProductDatabase';
import { fetchCategories } from '../../services/categoryLocalApiService';
import { fetchSuppliers } from '../../services/supplierService';
import type { Product } from '../../types';

const fetchProductsPageMock = vi.fn();
const fetchProductCreateOptionsMock = vi.fn();
const createProductMock = vi.fn();
const regenerateProductItemCodeMock = vi.fn();
const updateProductMock = vi.fn();
const searchStockMovementProductsMock = vi.fn();
const fetchProductMovementClassificationsMock = vi.fn();

vi.mock('../../services/productLocalApiService', () => ({
  fetchProductsPage: (...args: any[]) => fetchProductsPageMock(...args),
  fetchProductCreateOptions: (...args: any[]) => fetchProductCreateOptionsMock(...args),
  fetchProductById: vi.fn(),
  createProduct: (...args: any[]) => createProductMock(...args),
  regenerateProductItemCode: (...args: any[]) => regenerateProductItemCodeMock(...args),
  updateProduct: (...args: any[]) => updateProductMock(...args),
  deleteProduct: vi.fn(),
}));

vi.mock('../../services/stockMovementLocalApiService', () => ({
  searchStockMovementProducts: (...args: any[]) => searchStockMovementProductsMock(...args),
}));

vi.mock('../../services/inventoryMovementService', () => ({
  fetchProductMovementClassifications: (...args: any[]) => fetchProductMovementClassificationsMock(...args),
}));

vi.mock('../../services/categoryLocalApiService', () => ({
  fetchCategories: vi.fn().mockResolvedValue({ items: [] }),
}));

vi.mock('../../services/supplierService', () => ({
  fetchSuppliers: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../services/suggestedStockService', () => ({
  clearNotListedRemarks: vi.fn().mockResolvedValue(0),
}));

vi.mock('../ToastProvider', () => ({
  useToast: () => ({ addToast: vi.fn() }),
}));

const sampleProduct: Product = {
  id: 'product-1',
  part_no: 'QK2-001',
  oem_no: 'OEM-001',
  brand: 'ISHINOMOTO',
  barcode: '1234567890',
  no_of_pieces_per_box: 12,
  item_code: '66391',
  description: 'PLUNGER',
  packing: '12 pcs',
  specifications: 'FLAT',
  size: '',
  reorder_quantity: 8,
  status: 'Active',
  category: 'Fuel Injection',
  descriptive_inquiry: '',
  no_of_holes: '',
  replenish_quantity: 24,
  original_pn_no: 'P-P207',
  application: 'ISUZU 10PD1, 8PC, 8PD1, 8PC1',
  location: 'V1-008',
  no_of_cylinder: '',
  cost: 390,
  price_aa: 450,
  price_bb: 0,
  price_cc: 0,
  price_dd: 0,
  price_vip1: 430,
  price_vip2: 420,
  price_vip3: 0,
  stock_wh1: 5,
  stock_wh2: 2,
  stock_wh3: 3,
  stock_wh4: 0,
  stock_wh5: 0,
  stock_wh6: 0,
  supplier_costs: [{
    supplier_id: 'supplier-1',
    supplier_code: 'QKHT',
    supplier_name: 'QKHT DIESEL PARTS',
    cost: 390,
    rank: 1,
    status: 'Preferred Supplier 1',
  }],
  last_receive_quantity: 25,
  last_receive_date: '2026-07-20 10:30:00',
  incident_report_count: 2,
  return_report_count: 1,
  last_price_update: '2026-07-21 08:00:00',
  sales_by_year: {
    '2026': 26,
    '2024': 24,
    '2025': 25,
  },
};

describe('ProductDatabase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchSuppliers).mockResolvedValue([]);
    fetchProductsPageMock.mockResolvedValue({
      items: [sampleProduct],
      meta: {
        page: 1,
        per_page: 100,
        total: 1,
        total_pages: 1,
      },
    });
    fetchProductCreateOptionsMock.mockResolvedValue({
      codePrefixes: [{ id: 10, name: 'QK-', nextItemCode: 'QK-123' }, { id: 11, name: 'FG', nextItemCode: 'FG1' }],
      priceGroups: [],
    });
    createProductMock.mockResolvedValue(undefined);
    regenerateProductItemCodeMock.mockResolvedValue({ item_code: 'QK-123', product_code_prefix: 'QK-' });
    updateProductMock.mockResolvedValue(undefined);
    searchStockMovementProductsMock.mockResolvedValue([]);
    fetchProductMovementClassificationsMock.mockResolvedValue(new Map());
  });

  it('loads suppliers even when categories fail and refreshes them when the tab reopens', async () => {
    const existingSupplier = {
      id: 'supplier-1',
      name: 'Existing Supplier',
      code: null,
      remarks: null,
      address: null,
      contact_person: null,
      tin: null,
    };
    vi.mocked(fetchCategories).mockRejectedValueOnce(new Error('Forbidden'));
    vi.mocked(fetchSuppliers)
      .mockResolvedValueOnce([existingSupplier])
      .mockResolvedValueOnce([
        existingSupplier,
        { ...existingSupplier, id: 'supplier-2', name: 'New Supplier' },
      ]);
    render(<ProductDatabase currentUser={{ id: 'owner-1', role: 'Owner' } as any} initialCreate />);

    const supplierTab = await screen.findByRole('tab', { name: 'Supplier & Costing' });
    fireEvent.click(supplierTab);
    fireEvent.click(screen.getByRole('button', { name: 'Add Supplier' }));
    expect(await screen.findByRole('option', { name: 'Existing Supplier' })).toHaveValue('supplier-1');
    expect(screen.queryByRole('option', { name: 'New Supplier' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Product Details' }));
    fireEvent.click(supplierTab);
    expect(await screen.findByRole('option', { name: 'New Supplier' })).toHaveValue('supplier-2');
  });

  it('submits the selected legacy prefix so the API can assign its next running number', async () => {
    render(<ProductDatabase currentUser={{ id: 'owner-1', role: 'Owner' } as any} initialCreate />);

    const codeSelect = await screen.findByDisplayValue('Select Item Code Prefix');
    expect(codeSelect).toHaveValue('');
    expect(within(codeSelect).getByRole('option', { name: 'QK-' })).toHaveValue('QK-');

    fireEvent.change(codeSelect, { target: { value: 'QK-' } });
    expect(screen.getByText('Next item code: QK-123')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Input Part Number'), { target: { value: 'QK-TEST-001' } });
    fireEvent.change(screen.getByPlaceholderText('Input Description'), { target: { value: 'Running number test item' } });
    fireEvent.change(screen.getByPlaceholderText('Input Replenish Qty'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await vi.waitFor(() => expect(createProductMock).toHaveBeenCalledTimes(1));
    expect(createProductMock).toHaveBeenCalledWith(expect.objectContaining({
      part_no: 'QK-TEST-001',
      product_code_prefix: 'QK-',
      create_product_code_prefix: false,
      description: 'Running number test item',
      replenish_quantity: 7,
    }));
  });

  it('allows a new prefix to be entered and submits it as a new legacy code prefix', async () => {
    fetchProductCreateOptionsMock
      .mockResolvedValueOnce({ codePrefixes: [{ id: 10, name: 'QK-', nextItemCode: 'QK-123' }], priceGroups: [] })
      .mockResolvedValueOnce({ codePrefixes: [{ id: 10, name: 'QK-', nextItemCode: 'QK-123' }, { id: 12, name: 'NEW-', nextItemCode: 'NEW-1' }], priceGroups: [] });
    render(<ProductDatabase currentUser={{ id: 'owner-1', role: 'Owner' } as any} initialCreate />);

    fireEvent.change(await screen.findByDisplayValue('Select Item Code Prefix'), {
      target: { value: '__add_product_code_prefix__' },
    });
    fireEvent.change(screen.getByPlaceholderText('Input New Code'), { target: { value: 'NEW-' } });
    fireEvent.change(screen.getByPlaceholderText('Input Part Number'), { target: { value: 'QK-NEW-001' } });
    fireEvent.change(screen.getByPlaceholderText('Input Description'), { target: { value: 'New prefix test item' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await vi.waitFor(() => expect(createProductMock).toHaveBeenCalledTimes(1));
    expect(createProductMock).toHaveBeenCalledWith(expect.objectContaining({
      product_code_prefix: 'NEW-',
      create_product_code_prefix: true,
    }));
    expect(await screen.findByRole('option', { name: 'NEW-' })).toBeInTheDocument();
    expect(fetchProductCreateOptionsMock).toHaveBeenCalledTimes(2);
  });

  it('regenerates an existing product code when its field is cleared and a prefix is selected', async () => {
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    await screen.findByText('QK2-001');
    fireEvent.click(screen.getByTitle('View full details'));
    fireEvent.change(screen.getByDisplayValue(sampleProduct.item_code), { target: { value: '' } });

    const prefixSelect = screen.getByRole('combobox', { name: 'New item code prefix' });
    expect(prefixSelect).toHaveValue('');
    fireEvent.change(prefixSelect, { target: { value: 'QK-' } });

    await vi.waitFor(() => expect(regenerateProductItemCodeMock).toHaveBeenCalledWith(sampleProduct.id, 'QK-'));
    expect(await screen.findByDisplayValue('QK-123')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'New item code prefix' })).not.toBeInTheDocument();
    expect(updateProductMock).not.toHaveBeenCalled();
  });

  afterEach(() => {
    cleanup();
  });

  it('matches the legacy product database form and record-table workflow', async () => {
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    expect(await screen.findByText('QK2-001')).toBeInTheDocument();
    expect(fetchProductsPageMock).toHaveBeenCalledWith(expect.objectContaining({ status: 'active' }));
    expect(screen.getByDisplayValue('All Unhidden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Product Details' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Supplier & Costing' }));
    expect(screen.getByText('Supplier COG')).toBeInTheDocument();
    expect(screen.getByText('QKHT DIESEL PARTS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Pricing & Stock' }));
    expect(screen.getByText('Price List')).toBeInTheDocument();
    expect(screen.getAllByText('VIP 1').length).toBeGreaterThan(0);
    expect(screen.getAllByText('VIP 2').length).toBeGreaterThan(0);
    expect(screen.getAllByText('VIP 3').length).toBeGreaterThan(0);
    expect(screen.queryByText('AA')).not.toBeInTheDocument();
    expect(screen.queryByText('Platinum')).not.toBeInTheDocument();
    expect(screen.queryByText('Regular')).not.toBeInTheDocument();
    expect(screen.queryByText('Silver')).not.toBeInTheDocument();
    expect(screen.queryByText('Gold')).not.toBeInTheDocument();
    expect(screen.queryByText('AAA')).not.toBeInTheDocument();
    expect(screen.getByText('Specifications')).toBeInTheDocument();
    expect(screen.getByText('Supplier (Cost of Goods)')).toBeInTheDocument();
    expect(screen.getByText('Stock & Reorder')).toBeInTheDocument();
    expect(screen.getByText('Price List (Per Piece)')).toBeInTheDocument();
    expect(screen.getByText('Last Price Update')).toBeInTheDocument();
    expect(screen.getByText('Preferred Supplier 1')).toBeInTheDocument();
    expect(screen.getByText('Preferred Supplier 1').closest('div')).toHaveClass('h-12', 'items-center');
    expect(screen.getByText('25')).toBeInTheDocument();
    expect(screen.getByText('(07/20/26)')).toBeInTheDocument();
    const productTable = screen.getByText('Specifications').closest('table');
    expect(productTable).toHaveClass('w-full', 'table-fixed');
    expect(within(productTable!).getByText('ISUZU 10PD1, 8PC, 8PD1, 8PC1')).toBeInTheDocument();
    expect(productTable).toHaveClass('text-[clamp(8px,0.72vw,12px)]');
    expect(productTable).not.toHaveClass('min-w-[1900px]');
    expect(productTable?.parentElement).toHaveClass('overflow-y-auto', 'overflow-x-hidden');
    expect(screen.getByRole('button', { name: 'QK2-001' })).toHaveClass('whitespace-nowrap', 'overflow-hidden');
    expect(screen.queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(screen.getByText('All items loaded')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('View full details'));
    expect(screen.getByDisplayValue('QK2-001')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ISUZU 10PD1, 8PC, 8PD1, 8PC1')).toBeInTheDocument();
    expect(screen.getByDisplayValue('8')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('lists yearly sales from 2013 through the current year without clipping them', async () => {
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    await screen.findByText('QK2-001');
    const yearlySalesCell = screen.getByText('2018:').closest('td');
    const expectedYears = Array.from({ length: new Date().getFullYear() - 2013 + 1 }, (_, index) => `${2013 + index}:`);

    expect(yearlySalesCell).not.toBeNull();
    expect(within(yearlySalesCell!).getAllByText(/^20\d{2}:$/).map((year) => year.textContent)).toEqual(expectedYears);
    expect(within(yearlySalesCell!).getByText('2024:').nextElementSibling).toHaveTextContent('24 pcs');
    expect(within(yearlySalesCell!).getByText('2026:').nextElementSibling).toHaveTextContent('26 pcs');
  });

  it('uses every product-table column and gives yearly sales enough width', async () => {
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    await screen.findByText('QK2-001');
    const productTable = screen.getByText('Specifications').closest('table');
    const columns = productTable?.querySelectorAll('col');

    expect(columns).toHaveLength(23);
    expect(columns?.[6]).toHaveStyle({ width: '6%' });
    expect(columns?.[19]).toHaveStyle({ width: '8.084%' });
  });

  it('opens the matching 12-month incident and return reports in new tabs', async () => {
    const openWindow = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    await screen.findByText('QK2-001');
    fireEvent.click(screen.getByRole('button', { name: 'Open incident report for QK2-001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open return report for QK2-001' }));

    expect(openWindow).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('#/warehouse-reports-incident-reports?view=part&search=QK2-001'),
      '_blank',
      'noopener,noreferrer'
    );
    expect(openWindow).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('#/accounting-reports-sales-return-report?search=QK2-001'),
      '_blank',
      'noopener,noreferrer'
    );
    openWindow.mockRestore();
  });

  it('keeps zero visible when clearing a product reorder quantity', async () => {
    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);

    await screen.findByText('QK2-001');
    fireEvent.click(screen.getByTitle('View full details'));

    const reorderQuantity = screen.getAllByRole('spinbutton')[0];
    fireEvent.change(reorderQuantity, { target: { value: '0' } });

    expect(reorderQuantity).toHaveValue(0);
  });

  it('loads and appends the next product batch when the list reaches the bottom', async () => {
    const secondProduct = {
      ...sampleProduct,
      id: 'product-2',
      part_no: 'QK2-002',
      item_code: '66392',
    };
    fetchProductsPageMock.mockReset();
    fetchProductsPageMock
      .mockResolvedValueOnce({
        items: [sampleProduct],
        meta: { page: 1, per_page: 100, total: 2, total_pages: 2 },
      })
      .mockResolvedValueOnce({
        items: [secondProduct],
        meta: { page: 2, per_page: 100, total: 2, total_pages: 2 },
      });

    render(<ProductDatabase currentUser={{ role: 'Owner' } as any} />);
    expect(await screen.findByText('QK2-001')).toBeInTheDocument();
    expect(screen.getByText('Scroll to the bottom to load more')).toBeInTheDocument();

    const viewport = screen.getByText('Specifications').closest('table')?.parentElement;
    expect(viewport).not.toBeNull();
    Object.defineProperties(viewport!, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 500 },
      scrollTop: { configurable: true, value: 500, writable: true },
    });
    fireEvent.scroll(viewport!);

    expect(await screen.findByText('QK2-002')).toBeInTheDocument();
    expect(fetchProductsPageMock).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, perPage: 100 }));
    expect(screen.getByText('Showing 2 of 2 records')).toBeInTheDocument();
    expect(screen.getByText('All items loaded')).toBeInTheDocument();
  });

  it('opens on Supplier & Costing when handed off from Reorder Report', async () => {
    render(<ProductDatabase currentUser={{ id: 'owner-1', email: 'owner@example.com', role: 'Owner', user_type: '1' }} initialDetailTab="suppliers" />);

    expect(await screen.findByRole('tab', { name: 'Supplier & Costing' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Supplier COG')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Product Details' })).toHaveAttribute('aria-selected', 'false');
  });
});
