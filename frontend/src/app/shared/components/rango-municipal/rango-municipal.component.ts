import { ChangeDetectorRef, Component, EventEmitter, inject, Input, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { from, of, Subscription } from 'rxjs';
import { catchError, concatMap, finalize } from 'rxjs/operators';
import { Municipio, MunicipioDetail, Semaforo } from '../../../core/models/municipio.model';
import { MunicipioService, Pesos } from '../../../core/services/municipio.service';
import { SemaforoLabelPipe } from '../../pipes/semaforo-label.pipe';

@Component({
  selector: 'app-rango-municipal',
  standalone: true,
  imports: [CommonModule, RouterModule, SemaforoLabelPipe],
  template: `
    <div class="p-lg">
      <div class="mb-4 flex flex-col gap-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <button
            *ngIf="!syncing"
            type="button"
            class="btn-primary !px-3 !py-2 text-label-sm inline-flex items-center gap-1.5 disabled:opacity-50"
            [disabled]="pendingMunicipios.length === 0"
            (click)="syncPending()"
          >
            <span class="material-symbols-outlined text-sm">sync</span>
            Sincronizar pendientes ({{ pendingMunicipios.length }})
          </button>
          <button
            *ngIf="syncing"
            type="button"
            class="btn-outline !px-3 !py-2 text-label-sm inline-flex items-center gap-1.5"
            (click)="stopSync()"
          >
            <span class="material-symbols-outlined text-sm animate-spin">sync</span>
            Detener ({{ syncProcessed }}/{{ syncTotal }})
          </button>
        </div>

        <div *ngIf="syncing" class="rounded-lg bg-surface-container-low p-2.5 text-body-sm" role="status">
          <div class="flex items-center justify-between text-on-surface-variant mb-1">
            <span class="truncate">Sincronizando {{ currentSyncName }}...</span>
            <span class="font-semibold text-on-surface">{{ syncProgressPct }}%</span>
          </div>
          <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
            <div
              class="h-full bg-primary transition-all duration-300"
              [style.width.%]="syncProgressPct"
            ></div>
          </div>
        </div>

        <p
          *ngIf="!syncing && syncMessage"
          class="rounded-lg bg-surface-container-low px-3 py-2 text-body-sm text-on-surface-variant"
          role="status"
        >
          {{ syncMessage }}
        </p>
      </div>

      <input
        type="search"
        placeholder="Buscar municipio..."
        aria-label="Buscar municipio"
        class="w-full border rounded-lg p-2 mb-4"
        (input)="onSearch($event)"
      />
      <select
        class="w-full border rounded-lg p-2 mb-4"
        aria-label="Filtrar por estado"
        (change)="onStatus($event)"
      >
        <option value="">Todos</option>
        <option value="VERDE">{{ 'VERDE' | semaforoLabel }}</option>
        <option value="AMBAR">{{ 'AMBAR' | semaforoLabel }}</option>
        <option value="ROJO">{{ 'ROJO' | semaforoLabel }}</option>
        <option value="PENDIENTE">{{ 'PENDIENTE' | semaforoLabel }}</option>
      </select>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" class="pr-3 text-left">Municipio</th>
              <th scope="col" class="px-3">Estado</th>
              <th scope="col" class="pl-3">WLC</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let municipio of filteredMunicipios" class="border-b">
              <td class="py-2 pr-3">
                <a
                  class="text-primary underline"
                  [routerLink]="['/municipio', municipio.codigo_ine]"
                  >{{ municipio.nombre }}</a
                >
              </td>
              <td class="px-3 text-center">
                <span
                  class="text-[11px]"
                  [ngClass]="statusClasses[municipio.wlc?.semaforo ?? 'PENDIENTE']"
                  >{{ municipio.wlc?.semaforo | semaforoLabel }}</span
                >
              </td>
              <td class="pl-3 text-center">
                {{ municipio.wlc ? (municipio.wlc.indice_wlc | number: '1.1-1') : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-4 text-sm">Mostrando {{ filteredMunicipios.length }} municipios</p>
    </div>
  `,
})
export class RangoMunicipalComponent implements OnDestroy {
  @Input() municipios: Municipio[] = [];
  @Input() pesos: Pesos = {};
  @Output() municipioSynced = new EventEmitter<Municipio>();

  readonly statusClasses: Record<Semaforo, string> = {
    VERDE: 'badge-verde',
    AMBAR: 'badge-ambar',
    ROJO: 'badge-rojo',
    PENDIENTE: 'badge-pendiente',
  };
  searchTerm = '';
  status = '';

  syncing = false;
  syncTotal = 0;
  syncProcessed = 0;
  syncSucceeded = 0;
  syncErrors = 0;
  currentSyncName = '';
  syncMessage: string | null = null;

  private syncSubscription?: Subscription;
  private readonly municipioService = inject(MunicipioService, { optional: true });
  private readonly cdr = inject(ChangeDetectorRef);

  get pendingMunicipios(): Municipio[] {
    return this.municipios.filter(
      (m) => !m.hidratado || (m.wlc?.semaforo ?? 'PENDIENTE') === 'PENDIENTE',
    );
  }

  get syncProgressPct(): number {
    if (!this.syncTotal) return 0;
    return Math.round((this.syncProcessed / this.syncTotal) * 100);
  }

  get filteredMunicipios(): Municipio[] {
    return this.municipios
      .filter(
        (m) =>
          m.nombre.toLowerCase().includes(this.searchTerm) &&
          (!this.status || (m.wlc?.semaforo ?? 'PENDIENTE') === this.status),
      )
      .slice()
      .sort((a, b) => (b.wlc?.indice_wlc ?? -1) - (a.wlc?.indice_wlc ?? -1));
  }

  ngOnDestroy(): void {
    this.syncSubscription?.unsubscribe();
  }

  syncPending(): void {
    const queue = this.pendingMunicipios.slice();
    if (!queue.length || !this.municipioService || this.syncing) return;

    this.syncing = true;
    this.syncTotal = queue.length;
    this.syncProcessed = 0;
    this.syncSucceeded = 0;
    this.syncErrors = 0;
    this.currentSyncName = queue[0].nombre;
    this.syncMessage = null;
    this.cdr.markForCheck();

    this.syncSubscription = from(queue)
      .pipe(
        concatMap((municipio) => {
          this.currentSyncName = municipio.nombre;
          this.cdr.markForCheck();
          return this.municipioService!.getMunicipioDetail(
            municipio.codigo_ine,
            false,
            this.pesos,
          ).pipe(
            catchError((err) => {
              console.error(`Error al sincronizar ${municipio.codigo_ine}:`, err);
              return of(null);
            }),
          );
        }),
        finalize(() => {
          const wasStopped = this.syncProcessed < this.syncTotal;
          this.syncing = false;
          this.currentSyncName = '';
          const base = wasStopped
            ? `Sincronización detenida: ${this.syncSucceeded} de ${this.syncTotal} actualizados`
            : `Sincronización completada: ${this.syncSucceeded} actualizados`;
          this.syncMessage =
            this.syncErrors > 0 ? `${base} (${this.syncErrors} con error).` : `${base}.`;
          this.cdr.markForCheck();
        }),
      )
      .subscribe((detail) => {
        this.syncProcessed++;
        if (detail) {
          this.syncSucceeded++;
          this.municipioSynced.emit(this.toMunicipioItem(detail));
        } else {
          this.syncErrors++;
        }
        this.cdr.markForCheck();
      });
  }

  stopSync(): void {
    this.syncSubscription?.unsubscribe();
    this.syncSubscription = undefined;
  }

  onSearch(event: Event): void {
    this.searchTerm = (event.target as HTMLInputElement).value.toLowerCase();
  }

  onStatus(event: Event): void {
    this.status = (event.target as HTMLSelectElement).value;
  }

  private toMunicipioItem(detail: MunicipioDetail): Municipio {
    return {
      codigo_ine: detail.codigo_ine,
      nombre: detail.nombre,
      provincia: detail.provincia,
      comarca: detail.comarca,
      latitud: detail.latitud,
      longitud: detail.longitud,
      hidratado: detail.hidratado,
      poblacion_actual: detail.poblacion_actual,
      variacion_10a_pct: detail.variacion_10a_pct,
      cobertura_fibra_pct: detail.infraestructura?.cobertura_fibra_pct ?? null,
      num_ayudas_abiertas: detail.convocatorias.length,
      wlc: detail.wlc,
    };
  }
}
