import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import { HcmUnavailableException } from './exceptions/hcm-unavailable.exception';

@Injectable()
export class HcmService {
  private readonly logger = new Logger(HcmService.name);
  private readonly baseUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.baseUrl = this.configService.get<string>('HCM_BASE_URL', 'http://localhost:4000');
  }

  async getBalance(employeeId: string, locationId: string, leaveType: string): Promise<any> {
    const url = `${this.baseUrl}/hcm/balance`;
    this.logger.log(`GET ${url} params=${JSON.stringify({ employeeId, locationId, leaveType })}`);

    try {
      const response = await firstValueFrom(
        this.httpService.get(url, {
          params: { employeeId, locationId, leaveType },
          timeout: 5000,
        }),
      );
      this.logger.log(`GET ${url} success: ${JSON.stringify(response.data)}`);
      return response.data;
    } catch (err) {
      this.logger.error(`GET ${url} failed: ${err.message}`);
      if (this.isUnavailableError(err)) {
        throw new HcmUnavailableException();
      }
      throw err;
    }
  }

  async submitRequest(data: object): Promise<any> {
    const url = `${this.baseUrl}/hcm/timeoff`;
    this.logger.log(`POST ${url} body=${JSON.stringify(data)}`);

    try {
      const response = await firstValueFrom(
        this.httpService.post(url, data, {
          timeout: 5000,
        }),
      );
      this.logger.log(`POST ${url} success: ${JSON.stringify(response.data)}`);
      return response.data;
    } catch (err) {
      this.logger.error(`POST ${url} failed: ${err.message}`);
      if (this.isUnavailableError(err)) {
        throw new HcmUnavailableException();
      }
      throw err;
    }
  }

  private isUnavailableError(err: any): boolean {
    if (err instanceof AxiosError) {
      const code = err.code;
      const status = err.response?.status;
      if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT') return true;
      if (status === 0) return true;
      if (code === 'ECONNABORTED') return true; // axios timeout
    }
    return false;
  }
}
