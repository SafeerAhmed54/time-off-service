import { DataSource, DataSourceOptions } from 'typeorm';

const isTest = process.env.NODE_ENV === 'test';
const isProd = process.env.NODE_ENV === 'production';

export const dataSourceOptions: DataSourceOptions = {
  type: 'sqljs',
  location: isTest ? undefined : 'time-off.sqlite',
  autoSave: !isTest,
  entities: [__dirname + '/src/**/*.entity{.ts,.js}'],
  synchronize: !isProd,
  logging: false,
};

export const AppDataSource = new DataSource(dataSourceOptions);
