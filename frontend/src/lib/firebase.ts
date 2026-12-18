import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider } from 'firebase/auth'

// These values identify the Firebase project in the browser. They are public by design
// (security comes from Firebase rules and from the backend verifying every token).
const firebaseConfig = {
  apiKey: 'AIzaSyCwMF9PMVjvQusFPxbaRE1xoJzlkf_TFVI',
  authDomain: 'musafir-82723.firebaseapp.com',
  projectId: 'musafir-82723',
  storageBucket: 'musafir-82723.firebasestorage.app',
  messagingSenderId: '170866907091',
  appId: '1:170866907091:web:22091dd2d48ce547768126',
}

export const firebaseApp = initializeApp(firebaseConfig)
export const firebaseAuth = getAuth(firebaseApp)
export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })
