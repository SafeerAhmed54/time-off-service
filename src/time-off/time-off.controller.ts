import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Headers,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { Response } from 'express';
import { TimeOffService } from './time-off.service';
import { CreateRequestDto } from './dto/create-request.dto';
import { IdempotencyInterceptor } from '../common/interceptors/idempotency.interceptor';

@Controller('time-off/requests')
export class TimeOffController {
  constructor(private readonly timeOffService: TimeOffService) {}

  @Post()
  @UseInterceptors(IdempotencyInterceptor)
  async createRequest(
    @Body() dto: CreateRequestDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      const result = await this.timeOffService.createRequest(dto, idempotencyKey);
      if (result.pending) {
        res.status(202);
        return {
          data: result.request,
          message: 'Request accepted, pending HCM confirmation',
          statusCode: 202,
        };
      }
      res.status(201);
      return {
        data: result.request,
        message: 'Time-off request created',
        statusCode: 201,
      };
    } catch (err) {
      throw err;
    }
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    try {
      const data = await this.timeOffService.findById(id);
      return { data, message: 'Success', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Get()
  async findAll(
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    try {
      const data = await this.timeOffService.findAll({ employeeId, status });
      return { data, message: 'Success', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Patch(':id/approve')
  async approve(@Param('id') id: string) {
    try {
      const data = await this.timeOffService.approve(id);
      return { data, message: 'Request approved', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Patch(':id/reject')
  async reject(@Param('id') id: string) {
    try {
      const data = await this.timeOffService.reject(id);
      return { data, message: 'Request rejected', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }

  @Delete(':id')
  async cancel(@Param('id') id: string) {
    try {
      const data = await this.timeOffService.cancel(id);
      return { data, message: 'Request cancelled', statusCode: 200 };
    } catch (err) {
      throw err;
    }
  }
}
