import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'

import {
  ICreateManualVariant,
  IDeleteManualVariant,
  IEditVariant,
  IListVariants,
  IReleaseVariantOverride,
} from '@api/product/application'
import { User } from '@api/users/domain'
import { SuccessResponse } from '@common/api'
import { AdminOnly, AdminWriteOnly, ReqUser } from '@common/decorator'
import {
  CREATE_MANUAL_VARIANT,
  DELETE_MANUAL_VARIANT,
  EDIT_VARIANT,
  LIST_VARIANTS,
  RELEASE_VARIANT_OVERRIDE,
} from '@common/di'
import { ZodValidationPipe, uuidSchema } from '@common/validations'

import {
  CreateManualVariantBody,
  CreateManualVariantSchema,
  EditVariantBody,
  EditVariantSchema,
  ListVariantsQuery,
  ListVariantsQuerySchema,
} from '../../dtos'
import { VariantPresenter } from '../../presenters'

const idPipe = new ZodValidationPipe(uuidSchema)

@Controller('admin/variants')
export default class AdminVariantManageController {
  constructor(
    @Inject(LIST_VARIANTS) private readonly listVariants: IListVariants,
    @Inject(CREATE_MANUAL_VARIANT) private readonly createVariant: ICreateManualVariant,
    @Inject(EDIT_VARIANT) private readonly editVariant: IEditVariant,
    @Inject(RELEASE_VARIANT_OVERRIDE) private readonly releaseOverride: IReleaseVariantOverride,
    @Inject(DELETE_MANUAL_VARIANT) private readonly deleteVariant: IDeleteManualVariant,
  ) {}

  @Get()
  @AdminOnly()
  async listController(
    @Query(new ZodValidationPipe(ListVariantsQuerySchema)) query: ListVariantsQuery,
  ) {
    const page = await this.listVariants.execute(query)
    return new SuccessResponse({
      messageObj: { message: 'common.variant.listSuccess' },
      code: 'VARIANT_LIST_SUCCESS',
      path: '/admin/variants',
      data: { items: page.variants.map(VariantPresenter.toAdmin), nextCursor: page.nextCursor },
    })
  }

  @Post()
  @AdminWriteOnly()
  async createController(
    @Body(new ZodValidationPipe(CreateManualVariantSchema)) body: CreateManualVariantBody,
    @ReqUser() user: User,
  ) {
    const variant = await this.createVariant.execute(body, user.id)
    return new SuccessResponse({
      messageObj: { message: 'common.variant.createSuccess' },
      code: 'VARIANT_CREATE_SUCCESS',
      path: '/admin/variants',
      status: HttpStatus.CREATED,
      data: VariantPresenter.toAdmin(variant),
    })
  }

  @Patch(':id')
  @AdminWriteOnly()
  async editController(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(EditVariantSchema)) body: EditVariantBody,
    @ReqUser() user: User,
  ) {
    const result = await this.editVariant.execute({ variantId: id, ...body }, user.id)
    return new SuccessResponse({
      messageObj: { message: 'common.variant.editSuccess' },
      code: 'VARIANT_EDIT_SUCCESS',
      path: `/admin/variants/${id}`,
      data: {
        variant: VariantPresenter.toAdmin(result.variant),
        unpublishedProductIds: result.unpublishedProductIds,
      },
    })
  }

  @Post(':id/release-override')
  @AdminWriteOnly()
  async releaseController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
    const variant = await this.releaseOverride.execute(id, user.id)
    return new SuccessResponse({
      messageObj: { message: 'common.variant.releaseOverrideSuccess' },
      code: 'VARIANT_RELEASE_OVERRIDE_SUCCESS',
      path: `/admin/variants/${id}/release-override`,
      data: VariantPresenter.toAdmin(variant),
    })
  }

  @Delete(':id')
  @AdminWriteOnly()
  async deleteController(@Param('id', idPipe) id: string, @ReqUser() user: User) {
    await this.deleteVariant.execute(id, user.id)
    return new SuccessResponse({
      messageObj: { message: 'common.variant.deleteSuccess' },
      code: 'VARIANT_DELETE_SUCCESS',
      path: `/admin/variants/${id}`,
      data: null,
    })
  }
}
