import 'reflect-metadata'
import 'dotenv/config'
import { Logger, ValidationPipe } from '@nestjs/common'
import compression from 'compression'
import helmet from 'helmet'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from './app.module'

const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:8080']

function corsOrigins(): string[] {
  const configured = String(process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return configured.length > 0 ? configured : DEV_ORIGINS
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule)

  app.use(compression())

  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }))

  const origins = corsOrigins()
  app.enableCors({
    origin: origins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
  new Logger('CORS').log(`Origens liberadas: ${origins.join(', ')}`)

  app.setGlobalPrefix('api')

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  )

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('Mega Map API').setVersion('0.1.0').build(),
  )
  SwaggerModule.setup('api/docs', app, document)

  await app.listen(Number(process.env.PORT ?? 8000), '0.0.0.0')
}

bootstrap()