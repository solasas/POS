import { createBrowserRouter } from 'react-router-dom'
import { AppLayout } from '../layouts/AppLayout'
import CategoriesPage from '../pages/CategoriesPage'
import DashboardPage from '../pages/DashboardPage'
import LoginPage from '../pages/LoginPage'
import NotFoundPage from '../pages/NotFoundPage'
import ProductFormPage from '../pages/ProductFormPage'
import PosPage from '../pages/PosPage'
import GoodsReceiptPage from '../pages/GoodsReceiptPage'
import InventoryPage from '../pages/InventoryPage'
import MovementsPage from '../pages/MovementsPage'
import ProductListPage from '../pages/ProductListPage'
import PurchaseOrderDetailPage from '../pages/PurchaseOrderDetailPage'
import PurchaseOrderFormPage from '../pages/PurchaseOrderFormPage'
import PurchaseOrderListPage from '../pages/PurchaseOrderListPage'
import ReceiveGoodsPage from '../pages/ReceiveGoodsPage'
import ReceivingQueuePage from '../pages/ReceivingQueuePage'
import SupplierDetailPage from '../pages/SupplierDetailPage'
import SupplierFormPage from '../pages/SupplierFormPage'
import SupplierListPage from '../pages/SupplierListPage'
import ReceiptPage from '../pages/ReceiptPage'
import SaleDetailPage from '../pages/SaleDetailPage'
import SalesHistoryPage from '../pages/SalesHistoryPage'
import { ProtectedRoute, RequireRole } from './guards'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    // standalone print view: no sidebar or top bar to hide
    path: '/receipt/:saleNumber',
    element: (
      <ProtectedRoute>
        <ReceiptPage />
      </ProtectedRoute>
    ),
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'pos', element: <PosPage /> },
      { path: 'sales', element: <SalesHistoryPage /> },
      { path: 'sales/:id', element: <SaleDetailPage /> },
      { path: 'products', element: <ProductListPage /> },
      {
        path: 'products/new',
        element: (
          <RequireRole min="MANAGER">
            <ProductFormPage />
          </RequireRole>
        ),
      },
      {
        path: 'products/:id/edit',
        element: (
          <RequireRole min="MANAGER">
            <ProductFormPage />
          </RequireRole>
        ),
      },
      { path: 'categories', element: <CategoriesPage /> },
      // purchasing and stock control are manager-and-above; the API enforces the same rule
      ...[
        { path: 'suppliers', element: <SupplierListPage /> },
        { path: 'suppliers/new', element: <SupplierFormPage /> },
        { path: 'suppliers/:id', element: <SupplierDetailPage /> },
        { path: 'suppliers/:id/edit', element: <SupplierFormPage /> },
        { path: 'purchase-orders', element: <PurchaseOrderListPage /> },
        { path: 'purchase-orders/new', element: <PurchaseOrderFormPage /> },
        { path: 'purchase-orders/:id', element: <PurchaseOrderDetailPage /> },
        { path: 'purchase-orders/:id/edit', element: <PurchaseOrderFormPage /> },
        { path: 'purchase-orders/:id/receive', element: <ReceiveGoodsPage /> },
        { path: 'receiving', element: <ReceivingQueuePage /> },
        { path: 'goods-receipts/:id', element: <GoodsReceiptPage /> },
        { path: 'inventory', element: <InventoryPage /> },
        { path: 'inventory/movements', element: <MovementsPage /> },
      ].map((route) => ({ ...route, element: <RequireRole min="MANAGER">{route.element}</RequireRole> })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
