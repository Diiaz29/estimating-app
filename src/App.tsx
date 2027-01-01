import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { supabaseConfigured } from './lib/supabase'
import Layout from './components/Layout'
import AppLock from './components/AppLock'
import Login from './pages/Login'
import FirstLoginPassword from './pages/FirstLoginPassword'
import Dashboard from './pages/Dashboard'
import Bids from './pages/Bids'
import BidDetail from './pages/BidDetail'
import Customers from './pages/Customers'
import CustomerDetail from './pages/CustomerDetail'
import Team from './pages/Team'
import Account from './pages/Account'
import More from './pages/More'
import Settings from './pages/Settings'
import Overhead from './pages/Overhead'
import Estimate from './pages/Estimate'
import RevisionView from './pages/RevisionView'
import OrderSheet from './pages/OrderSheet'
import MathView from './pages/MathView'
import Proposal from './pages/Proposal'
import Actuals from './pages/Actuals'
import Jobs from './pages/Jobs'
import ShopJobs from './pages/ShopJobs'
import ShopJob from './pages/ShopJob'
import PlanRoom from './pages/PlanRoom'
import Plans from './pages/Plans'
import Field from './pages/Field'
import FieldReportView from './pages/FieldReportView'
import ChangeOrderDoc from './pages/ChangeOrderDoc'
import Schedule from './pages/Schedule'
import TimeClock from './pages/TimeClock'
import Receipts from './pages/Receipts'
import Changes from './pages/Changes'
import MaterialOrders from './pages/MaterialOrders'
import Finances from './pages/Finances'
import QuickBooksReturn from './pages/QuickBooksReturn'
import Reports from './pages/Reports'
import LibrariesLayout from './components/LibrariesLayout'
import BidLayout from './components/BidLayout'
import AdminPage from './components/AdminPage'
import Materials from './pages/libraries/Materials'
import Finishes from './pages/libraries/Finishes'
import Assemblies from './pages/libraries/Assemblies'
import AssemblyDetail from './pages/libraries/AssemblyDetail'

function Gate() {
  const { session, loading } = useAuth()

  if (!supabaseConfigured) {
    return (
      <Center>
        <p className="text-sm text-slate-600">
          Supabase isn't configured — the app needs its URL and key to run.
        </p>
      </Center>
    )
  }
  if (loading) {
    return (
      <Center>
        <p className="text-sm text-slate-400">Loading…</p>
      </Center>
    )
  }
  if (!session) return <Login />
  if (session.user.app_metadata?.must_change_password === true) return <FirstLoginPassword />

  return (
    <AppLock userId={session.user.id}><Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/bids" element={<Bids />} />
        <Route path="/jobs" element={<ShopPage shop={<ShopJobs />}><Jobs /></ShopPage>} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/time" element={<TimeClock />} />
        <Route path="/receipts" element={<Receipts />} />
        <Route path="/changes" element={<Changes />} />
        <Route path="/material-orders" element={<MaterialOrders />} />
        <Route path="/bids/:id" element={<BidLayout />}>
          <Route index element={<ShopPage shop={<ShopJob />}><BidDetail /></ShopPage>} />
          <Route path="estimate" element={<Estimate />} />
          <Route path="revisions/:revId" element={<RevisionView />} />
          <Route path="order" element={<OrderSheet />} />
          <Route path="math" element={<AdminPage><MathView /></AdminPage>} />
          <Route path="proposal" element={<Proposal />} />
          <Route path="actuals" element={<Actuals />} />
          <Route path="budget" element={<Navigate to="../actuals" replace />} />
          <Route path="schedule" element={<Navigate to="/schedule" replace />} />
          <Route path="plans" element={<Plans />} />
          <Route path="plans/room" element={<PlanRoom />} />
          <Route path="field" element={<Field />} />
          <Route path="field/report/:reportId" element={<FieldReportView />} />
          <Route path="co/:coId" element={<ChangeOrderDoc />} />
        </Route>
        <Route path="/finances" element={<AdminPage><Finances /></AdminPage>} />
        <Route path="/quickbooks" element={<AdminPage><QuickBooksReturn /></AdminPage>} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/contractors" element={<Customers />} />
        <Route path="/contractors/:id" element={<CustomerDetail />} />
        <Route path="/libraries" element={<LibrariesLayout />}>
          <Route index element={<Materials />} />
          <Route path="hardware" element={<Materials mode="hardware" />} />
          <Route path="finishes" element={<Finishes />} />
          <Route path="assemblies" element={<Assemblies />} />
        </Route>
        <Route path="/libraries/assemblies/:id" element={<AssemblyDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/overhead" element={<Overhead />} />
        <Route path="/team" element={<Team />} />
        <Route path="/more" element={<More />} />
        <Route path="/account" element={<Account />} />
        <Route path="*" element={<Dashboard />} />
      </Route>
    </Routes></AppLock>
  )
}

/** The shop login gets its own page, with what to build and no prices. */
function ShopPage({ shop, children }: { shop: ReactNode; children: ReactNode }) {
  const { isShop } = useAuth()
  return isShop ? shop : children
}

function Center({ children }: { children: ReactNode }) {
  return <div className={`zaid-login zaid-app ${localStorage.getItem('theme') === 'dark' ? 'dark' : ''}`}>{children}</div>
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Gate />
      </BrowserRouter>
    </AuthProvider>
  )
}
