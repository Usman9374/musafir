import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { UserContext } from './lib/hooks'
import NewTrip from './pages/NewTrip'
import TripPage from './pages/TripPage'
import Trips from './pages/Trips'
import Memory from './pages/Memory'
import Evaluation from './pages/Evaluation'

export default function App() {
  // single-user app: there is no sign in
  const userId = 'demo'
  const setUserId = () => {}
  return (
    <UserContext.Provider value={{ userId, setUserId }}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<NewTrip />} />
          <Route path="trip/:id" element={<TripPage />} />
          <Route path="trips" element={<Trips />} />
          <Route path="memory" element={<Memory />} />
          <Route path="evaluation" element={<Evaluation />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </UserContext.Provider>
  )
}
