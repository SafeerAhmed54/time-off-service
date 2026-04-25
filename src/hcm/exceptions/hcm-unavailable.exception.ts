import { ServiceUnavailableException } from '@nestjs/common';

export class HcmUnavailableException extends ServiceUnavailableException {
  constructor() {
    super('HCM service is unavailable');
  }
}
