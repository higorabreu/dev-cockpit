import { describe, expect, it } from 'vitest'
import { hostEnvironment } from './environment.ts'

describe('hostEnvironment', () => {
  it('should keep only the allowed names when given the daemon environment', () => {
    // Arrange
    const environment = {
      PATH: '/usr/bin',
      HOME: '/home/ana',
      ELECTRON_RUN_AS_NODE: '1',
      GITHUB_TOKEN: 'ghp_secret',
      AWS_SECRET_ACCESS_KEY: 'secret',
      DCK_ENDPOINT: '/run/user/1000/dck/dck.sock',
      https_proxy: 'http://proxy.example.com:3128',
    }

    // Act
    const kept = hostEnvironment(environment)

    // Assert
    expect(kept).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/ana',
      ELECTRON_RUN_AS_NODE: '1',
      https_proxy: 'http://proxy.example.com:3128',
    })
  })
})
