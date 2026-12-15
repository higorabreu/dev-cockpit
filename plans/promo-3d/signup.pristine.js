import { findUser, saveUser } from './users.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 12

export function signup(body) {
  const email = String(body.email ?? '').trim().toLowerCase()
  if (!EMAIL.test(email)) {
    return { status: 400, error: 'Enter a valid email address' }
  }
  if (String(body.password ?? '').length < MIN_PASSWORD) {
    return { status: 400, error: `Use at least ${MIN_PASSWORD} characters` }
  }
  if (findUser(email)) {
    return { status: 409, error: 'Email already registered' }
  }
  const user = saveUser({ email, password: body.password })
  return { status: 201, user: { email: user.email } }
}
