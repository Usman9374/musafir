import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { UserContext } from './lib/hooks'
import { useAuth } from './lib/auth'
import { Spinner } from './components/ui'
import AuthPage from './pages/AuthPage'
import NewTrip from './pages/NewTrip'
import TripPage from './pages/TripPage'
import Trips from './pages/Trips'
import Memory from './pages/Memory'
import Evaluation from './pages/Evaluation'

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth()
  const loc = useLocation()
  if (!ready) return <div className="flex h-full items-center justify-center"><Spinner className="size-6" /></div>
  if (!user) return <Navigate to="/signin" replace state={{ from: loc.pathname + loc.search }} />
  // trips and preferences are stored per account
  return <UserContext.Provider value={{ userId: user.user_id, setUserId: () => {} }}>{children}</UserContext.Provider>
}

function GuestOnly({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth()
  if (!ready) return null
  return user ? <Navigate to="/" replace /> : <>{children}</>
}

export default function App() {
  return (
    <Routes>
      <Route path="signin" element={<GuestOnly><AuthPage mode="signin" /></GuestOnly>} />
      <Route path="signup" element={<GuestOnly><AuthPage mode="signup" /></GuestOnly>} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<NewTrip />} />
        <Route path="trip/:id" element={<TripPage />} />
        <Route path="trips" element={<Trips />} />
        <Route path="memory" element={<Memory />} />
        <Route path="evaluation" element={<Evaluation />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
