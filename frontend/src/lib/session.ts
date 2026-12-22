const TOKEN_KEY = 'musafir.token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

/** The server no longer knows this sign in (expired, or it restarted): go back to the sign in page. */
export function expireSession() {
  if (!getToken()) return
  clearToken()
  window.location.assign('/signin')
}
