import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsIn } from 'class-validator';
import { Model } from 'mongoose';
import { AppError } from './common/errors';
import { oid } from './common/ids';
import { toTicket } from './mappers';
import { RealtimeGateway } from './realtime';
import { KitchenTicket } from './schemas';

const ORDER = ['pending', 'preparing', 'ready'] as const;
type Status = (typeof ORDER)[number];

export class PatchTicketDto {
  @IsIn(['preparing', 'ready']) status!: 'preparing' | 'ready';
}

@Controller('kitchen/tickets')
export class KitchenController {
  constructor(
    @InjectModel(KitchenTicket.name) private readonly tickets: Model<KitchenTicket>,
    private readonly rt: RealtimeGateway,
  ) {}

  @Get() async list(@Query('status') status?: string) {
    const wanted = (status ?? '').split(',').filter((s): s is Status => (ORDER as readonly string[]).includes(s));
    const filter = wanted.length ? { status: { $in: wanted } } : {};
    return (await this.tickets.find(filter).sort({ createdAt: 1 }).limit(200).lean()).map(toTicket);
  }

  /** Solo avanza: pending → preparing → ready (se permite saltar de pending a ready). */
  @Patch(':id') async advance(@Param('id') id: string, @Body() dto: PatchTicketDto) {
    const t = await this.tickets.findById(oid(id, 'Comanda'));
    if (!t) throw new AppError('NOT_FOUND', 'Comanda no encontrada.');
    if (ORDER.indexOf(dto.status) <= ORDER.indexOf(t.status)) {
      throw new AppError('INVALID_STATE', `La comanda ya está en "${t.status}"; solo puede avanzar.`);
    }
    t.status = dto.status;
    await t.save();
    const out = toTicket(t);
    this.rt.emit('ticket.updated', out);
    return out;
  }
}
