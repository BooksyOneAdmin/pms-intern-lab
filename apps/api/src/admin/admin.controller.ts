import { Controller, HttpCode, Post } from "@nestjs/common"
import { seed } from "@pms/db"

@Controller("api/admin")
export class AdminController {
  /** Demo helper: wipe and reseed the whole property. */
  @Post("reset")
  @HttpCode(200)
  async reset() {
    await seed()
    return { status: "reset" }
  }
}
