import { describe, expect, it } from "vitest"
import {
  UserServiceCreateUserBody,
  UserServiceListUsersResponse,
  UserServiceUpdateUserBody
} from "@/api/generated/zod/user-service.zod"
import { toUserPage, toUserRecord } from "./mapping"

/**
 * 生成契约层的判据：orval 产出的 zod schema 必须真的在做运行时校验。
 *
 * 为什么单独钉这一条：orval 的 `client: "zod"` 若被改成 `react-query` 或关了
 * `useZodV4`，生成物仍能编译、页面也照跑——只是静默失去 FR-8 要求的
 * 「响应进入领域层前校验」。那时没有任何报错，只有后端改了字段后前端静默错位。
 * 所以这里同时验「合法响应通过」与「不合契约的被拒」。
 */
describe("生成的用户契约", () => {
  it("接受合法响应并保留字段", () => {
    const wire = UserServiceListUsersResponse.parse({
      users: [
        {
          id: "u-admin",
          username: "admin",
          roles: ["admin"],
          created_at: "2026-01-06T09:12:00Z"
        }
      ],
      total: 1
    })
    expect(wire.users?.[0]?.id).toBe("u-admin")
    expect(wire.total).toBe(1)
  })

  it("protojson 省略零值字段时，生成的 schema 不因缺字段而拒绝", () => {
    expect(UserServiceListUsersResponse.safeParse({}).success).toBe(true)
    expect(UserServiceListUsersResponse.safeParse({ users: [] }).success).toBe(true)
  })

  it("拒绝类型不符的响应（total 必须是数字）", () => {
    expect(UserServiceListUsersResponse.safeParse({ total: "many" }).success).toBe(false)
  })

  it("拒绝不符合 RFC3339 的时间戳", () => {
    expect(UserServiceListUsersResponse.safeParse({
      users: [
        { id: "u-x", created_at: "not-a-date" }
      ]
    }).success).toBe(false)
  })

  it("请求体同样由生成的 schema 约束（roles 必须是字符串数组）", () => {
    expect(UserServiceCreateUserBody.safeParse({
      id: "u-x",
      roles: ["admin"]
    }).success).toBe(true)
    expect(UserServiceCreateUserBody.safeParse({ id: "u-x", roles: "admin" }).success).toBe(false)
    expect(UserServiceUpdateUserBody.safeParse({ username: "u" }).success).toBe(true)
  })
})

describe("用户映射", () => {
  it("wire → 领域：缺省零值补默认、时间转 epoch", () => {
    const record = toUserRecord({ id: "u-a", created_at: "2026-02-18T11:40:00Z" })
    expect(record).toEqual({
      id: "u-a",
      username: "",
      roles: [],
      createdAt: Date.parse("2026-02-18T11:40:00Z"),
      updatedAt: null
    })
  })

  it("列表页：total 缺失时回落到列表长度", () => {
    const page = toUserPage({
      users: [
        { id: "u-a" },
        { id: "u-b" }
      ]
    })
    expect(page.total).toBe(2)
    expect(page.users.map(user => user.id)).toEqual(["u-a", "u-b"])
  })
})
