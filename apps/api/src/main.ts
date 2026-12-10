import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());

  const webOrigin = config.get<string>('WEB_ORIGIN', 'http://localhost:3000');
  const origin = webOrigin.includes(',')
    ? webOrigin
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : webOrigin;

  app.enableCors({
    origin,
    credentials: true,
  });

  const port = config.get<number>('PORT', 4000);
  await app.listen(port);
}
await bootstrap();
